import test from 'node:test';
import assert from 'node:assert/strict';
import {callProvider,classifyHttpFailure,discoverModels,parseTarget,providerRegistry} from '../src/providers.js';

test('Gemini API-key and Vertex OAuth are distinct provider modes', async()=>{
  const registry = providerRegistry({
    GEMINI_API_KEY: 'developer-api-key',
    DZ23_GEMINI_MODEL: 'google/model-fixture',
    DZ23_GEMINI_VERTEX_PROJECT_ID: 'example-project-12345',
    DZ23_GEMINI_VERTEX_LOCATION: 'global',
    DZ23_GEMINI_VERTEX_MODEL: 'google/model-fixture'
  });
  assert.equal(registry.gemini.baseURL, 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(registry.gemini.apiKey, 'developer-api-key');
  assert.equal(registry.gemini_vertex.baseURL, 'https://aiplatform.googleapis.com/v1/projects/example-project-12345/locations/global/endpoints/openapi');
  assert.equal(registry.gemini_vertex.authMode, 'google-cloud-adc');
  assert.equal(registry.gemini_vertex.apiKey, '');
  assert.equal(registry.gemini_vertex.credentialSource, 'google_adc');

  const old = globalThis.fetch; let request;
  globalThis.fetch = async(url, opts) => {
    request = {url, opts};
    return new Response(JSON.stringify({choices:[{message:{content:'vertex-ok'}}]}), {status:200});
  };
  try {
    const response = await callProvider(parseTarget('gemini_vertex', registry), [{role:'user', content:'hello'}], {
      getGoogleAccessToken: async() => 'short-lived-access-token', timeoutMs:1000
    });
    assert.equal(response.content, 'vertex-ok');
    assert.equal(request.url, `${registry.gemini_vertex.baseURL}/chat/completions`);
    assert.equal(request.opts.headers.authorization, 'Bearer short-lived-access-token');
    assert.equal(request.opts.headers['x-goog-api-key'], undefined);
    const apiResponse = await callProvider(parseTarget('gemini', registry), [{role:'user', content:'hello'}], {
      getGoogleAccessToken: async() => { throw new Error('OAuth must not be consulted for the API-key route'); }, timeoutMs:1000
    });
    assert.equal(apiResponse.content, 'vertex-ok');
    assert.equal(request.url, `${registry.gemini.baseURL}/chat/completions`);
    assert.equal(request.opts.headers.authorization, 'Bearer developer-api-key');
    const models = await discoverModels(parseTarget('gemini_vertex', registry), {
      getGoogleAccessToken: async() => 'short-lived-access-token', timeoutMs:1000
    });
    assert.deepEqual(models, {ok:false, models:[], kind:'catalog_unavailable', error:'catalog_unavailable'});
    assert.equal(request.url, `${registry.gemini.baseURL}/chat/completions`, 'catalog fallback must not make an undocumented request');
  } finally { globalThis.fetch = old; }
});

test('Vertex model discovery is unavailable without a documented catalog endpoint', async()=>{
  const target = parseTarget('gemini_vertex', providerRegistry({
    DZ23_GEMINI_VERTEX_PROJECT_ID: 'example-project-12345',
    DZ23_GEMINI_VERTEX_MODEL: 'google/model-fixture'
  }));
  await assert.doesNotReject(async()=>{
    const result = await discoverModels(target, {getGoogleAccessToken: async()=>{ throw new Error('must not request ADC for catalog'); }});
    assert.equal(result.kind, 'catalog_unavailable');
  });
});

test('Vertex OAuth route remains discoverable but disabled until project configuration exists', ()=>{
  const route = providerRegistry({}).gemini_vertex;
  assert.equal(route.baseURL, '');
  assert.equal(route.authMode, 'google-cloud-adc');
  assert.equal(route.credentialSource, 'google_adc');
  assert.equal(route.enabled, false);
  assert.equal(route.configured, false);
});

test('Vertex OAuth configuration rejects invalid project and location values', ()=>{
  assert.throws(()=>providerRegistry({DZ23_GEMINI_VERTEX_PROJECT_ID:'bad/project'}), /DZ23_GEMINI_VERTEX_PROJECT_ID or DZ23_GEMINI_VERTEX_LOCATION is invalid/);
  assert.throws(()=>providerRegistry({DZ23_GEMINI_VERTEX_PROJECT_ID:'example-project-12345', DZ23_GEMINI_VERTEX_LOCATION:'https://evil.invalid'}), /DZ23_GEMINI_VERTEX_PROJECT_ID or DZ23_GEMINI_VERTEX_LOCATION is invalid/);
});

test('Anthropic native Messages API adapter maps system/user and output', async()=>{
  const old=globalThis.fetch; let request;
  globalThis.fetch=async(url,opts)=>{ request={url,opts,body:JSON.parse(opts.body)}; return new Response(JSON.stringify({content:[{type:'text',text:'anthropic-ok'}],usage:{input_tokens:3,output_tokens:2}}),{status:200,headers:{'content-type':'application/json'}}); };
  try{
    const out=await callProvider({name:'anthropic',protocol:'anthropic',baseURL:'https://api.anthropic.com/v1',apiKey:'secret',model:'claude-test'},[{role:'system',content:'sys'},{role:'user',content:'hello'}],{timeoutMs:1000});
    assert.equal(out.content,'anthropic-ok');
    assert.equal(request.url,'https://api.anthropic.com/v1/messages');
    assert.equal(request.opts.headers['x-api-key'],'secret');
    assert.equal(request.body.system,'sys');
    assert.equal(request.body.messages[0].content,'hello');
  } finally { globalThis.fetch=old; }
});

test('quota classification handles rate and credit exhaustion',()=>{
  // v2.3.0 taxonomy: rate limits are retryable, credit/billing problems are not.
  assert.equal(classifyHttpFailure(429,'rate limit'),'rate_limited');
  assert.equal(classifyHttpFailure(400,'insufficient credit'),'billing_required');
});

test('provider response body is bounded', async()=>{
  const old=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'x'.repeat(1000)}}]}),{status:200});
  try{
    await assert.rejects(()=>callProvider({name:'custom',protocol:'openai',baseURL:'http://127.0.0.1:11434/v1',apiKey:'local',model:'m'},[{role:'user',content:'x'}],{timeoutMs:1000,maxResponseBytes:128}),/exceeds configured limit/);
  } finally { globalThis.fetch=old; }
});

test('provider empty assistant content is rejected for failover', async()=>{
  const old=globalThis.fetch;
  globalThis.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'   '}}]}),{status:200});
  try{
    await assert.rejects(()=>callProvider({name:'custom',protocol:'openai',baseURL:'http://127.0.0.1:11434/v1',apiKey:'local',model:'m'},[{role:'user',content:'x'}],{timeoutMs:1000}),/No assistant content/);
  } finally { globalThis.fetch=old; }
});
