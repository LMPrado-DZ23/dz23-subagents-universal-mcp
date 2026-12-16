import {missionStart, missionStatus, missionCancel} from './mission-manager.js';

/** Foreground M4 lifecycle commands. Dependencies are injected from the main CLI. */
export async function missionLifecycle(positionals, opts, io, {services, config, exactIds, validId, UsageError, print, EXIT}) {
  const [action, first, second] = positionals;
  if (action === 'start') {
    if (positionals.length !== 3 || !opts.goal) throw new UsageError('missions start requires <project_id> <mission_id> --goal <text>');
    if (!opts.yes) throw new UsageError('missions start may consume provider credits; re-run with --yes');
    const maxIterations = opts['max-iterations'];
    if (maxIterations !== undefined && (!/^\d+$/u.test(maxIterations) || Number(maxIterations) < 1 || Number(maxIterations) > 20)) {
      throw new UsageError('--max-iterations must be an integer from 1 to 20');
    }
    validId(first, 'project_id');
    validId(second, 'mission_id');
    const {memory, router} = await services(config(io.env));
    try {
      await exactIds(memory, first, second);
      const signals = io.signals || process;
      let interrupted = false;
      let interruptedSignal = null;
      let cancellationRequested = false;
      const onSignal = signal => { interrupted = true; interruptedSignal ||= signal; };
      const onInt = () => onSignal('SIGINT');
      const onTerm = () => onSignal('SIGTERM');
      signals.once('SIGINT', onInt);
      signals.once('SIGTERM', onTerm);
      try {
        const job = await missionStart({router, memory}, {project_id: first, mission_id: second, goal: opts.goal,
          ...(maxIterations === undefined ? {} : {max_iterations: Number(maxIterations)})});
        const terminal = new Set(['completed', 'awaiting_acceptance', 'failed', 'failed_safe', 'cancelled', 'deadline_exceeded', 'resumed', 'paused']);
        let status;
        while (true) {
          if (interrupted && !cancellationRequested) {
            cancellationRequested = true;
            await missionCancel(memory, job.job_id);
          }
          status = await missionStatus(memory, {job_id: job.job_id, project_id: first, mission_id: second});
          if (terminal.has(status.status)) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        const result = {...status, interrupted, ...(interruptedSignal ? {interrupted_signal: interruptedSignal} : {})};
        print(io, result, opts.json, value => `Mission ${value.project_id}/${value.mission_id}: ${value.status} (job ${value.job_id}, iteration ${value.iteration ?? 0})${value.reason ? `; reason=${value.reason}` : ''}${value.interrupted ? `; cancelled by ${value.interrupted_signal}` : ''}`);
        if (interrupted) return interruptedSignal === 'SIGTERM' ? 143 : 130;
        return ['failed', 'failed_safe', 'deadline_exceeded'].includes(status.status) ? EXIT.PROBLEMS : EXIT.OK;
      } finally {
        signals.removeListener('SIGINT', onInt);
        signals.removeListener('SIGTERM', onTerm);
      }
    } finally { memory.close?.(); }
  }
  if (action === 'status') {
    const jobId = first, projectId = second, missionId = positionals[3];
    if (positionals.length !== 4 || !jobId || !projectId || !missionId) throw new UsageError('missions status requires <job_id> <project_id> <mission_id>');
    validId(projectId, 'project_id');
    validId(missionId, 'mission_id');
    const {memory} = await services(config(io.env));
    try {
      await exactIds(memory, projectId, missionId);
      const result = await missionStatus(memory, {job_id: jobId, project_id: projectId, mission_id: missionId});
      print(io, result, opts.json, value => `Mission job ${value.job_id}: ${value.status}${value.persisted ? ' (persisted)' : ''}${value.reason ? `; reason=${value.reason}` : ''}`);
      return EXIT.OK;
    } finally { memory.close?.(); }
  }
  throw new UsageError('unknown mission lifecycle action');
}
