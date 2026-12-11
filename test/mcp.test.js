import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ProjectMemory} from '../src/memory.js';
import {Router} from '../src/core.js';
import {createMcpHandler} from '../src/mcp.js';

test('MCP initialize and tools/list are compatible JSON-RPC payloads', async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-'));
  const memory=new ProjectMemory(root);
  const cfg={rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000};
  const router=new Router(cfg,memory,{registry:{}});
  const h=createMcpHandler(router,memory);
  const init=await h({method:'initialize',params:{protocolVersion:'2025-06-18'}});
  assert.equal(init.serverInfo.name,'dz23-subagents-universal');
  const list=await h({method:'tools/list'});
  const names=list.tools.map(t=>t.name);
  for(const n of ['delegate','swarm_run','mission_status','memory_checkpoint','health_check','budget_reservations_list']) assert.ok(names.includes(n));
  const templates=await h({method:'resources/templates/list'});
  assert.equal(templates.resourceTemplates[0].uriTemplate,'dz23://mission/{project_id}/{mission_id}');
  const prompts=await h({method:'prompts/list'});
  assert.ok(prompts.prompts.some(p=>p.name==='audit_project'));
});

test('budget reservation inspection is project-scoped and read-only through MCP', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'dz23-mcp-budget-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const memory=new ProjectMemory(root);
  const router=new Router({rotation:[],policy:'free-first',maxConcurrency:2,timeoutMs:1000,maxContextChars:10000},memory,{registry:{}});
  await memory.startMission('p','m');
  await memory.reserveBudgetReservation({id:'usage-1',usage_id:'usage-1',day:new Date().toISOString().slice(0,10),scope:'mission',calls:1,tokens:10,cost:0.1,
    input_tokens:2,status:'submitted',created_at:new Date().toISOString(),project_id:'p',mission_id:'m',attempt_id:'attempt-1',provider_call_id:'call-1',provider:'fixture',model:'fixture-model'},
  {dailyCostUsd:1,projectCostUsd:1,missionCostUsd:1,missionCalls:2,missionTokens:100});
  const handler=createMcpHandler(router,memory);
  const result=await handler({method:'tools/call',params:{name:'budget_reservations_list',arguments:{project_id:'p'}}});
  assert.equal(result.structuredContent.total,1);
  assert.equal(result.structuredContent.reservations[0].status,'submitted');
  assert.equal(result.structuredContent.reservations[0].provider_attempt_correlation,'missing');
  assert.equal((await memory.listBudgetReservations('p')).total,1,'inspection must not mutate or release the reservation');
});
