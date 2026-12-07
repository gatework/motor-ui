import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type GovernanceRecord,
  jobPending,
  type LifecycleJob,
  latestJob,
  readGovernance,
  readJob,
  runLifecycle,
  runRiskReview,
} from '@/services/motor/firemon/governance-api';

export function useGovernanceReview(id: number, at: string | null) {
  const [value, setValue] = useState<GovernanceRecord>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  const attempted = useRef(new Map<number, string>());
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    setError('');
    const read = async () => {
      try {
        let data = await readGovernance(id, at, signal);
        if (signal.aborted) return;
        setValue(data);
        if (
          data.canReview &&
          !data.review &&
          !attempted.current.has(data.settings.version)
        ) {
          const key = crypto.randomUUID();
          attempted.current.set(data.settings.version, key);
          const review = await runRiskReview(id, data.settings.version, key);
          data = { ...data, review };
        }
        if (signal.aborted) return;
        setValue(data);
        setError('');
        const next =
          !at &&
          data.exceptions.reduce((soon, e) => {
            const change = Date.parse(
              e.state === 'scheduled'
                ? e.startsAt
                : e.state === 'active'
                  ? e.endsAt
                  : '',
            );
            return change > Date.parse(data.at)
              ? Math.min(soon, change - Date.parse(data.at))
              : soon;
          }, Infinity);
        if (jobPending(data.review)) timer = setTimeout(read, 1250);
        else if (next && Number.isFinite(next))
          timer = setTimeout(
            read,
            Math.max(250, Math.min(next + 100, 2147483600)),
          );
      } catch (err) {
        if (!signal.aborted)
          setError(err instanceof Error ? err.message : '风险检查读取失败');
      }
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, at, revision]);
  return { value, error, reload };
}

export function useConvergenceReviews(
  snapshot: number,
  enabled: boolean,
  canRun: boolean,
) {
  const [review, setReview] = useState<LifecycleJob>();
  const [plan, setPlan] = useState<LifecycleJob>();
  const [basis, setBasis] = useState<LifecycleJob>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((v) => v + 1), []);
  const attempted = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        let [report, cleanup] = await Promise.all([
          latestJob(snapshot, 'convergence', signal),
          latestJob(snapshot, 'cleanup', signal),
        ]);
        if (signal.aborted) return;
        if (!report && canRun && !attempted.current) {
          attempted.current = true;
          report = await runLifecycle(snapshot, 'convergence');
        }
        const basis =
          cleanup?.reviewId && cleanup.reviewId !== report?.id
            ? await readJob(cleanup.reviewId, signal)
            : report;
        if (signal.aborted) return;
        setReview(report);
        setPlan(cleanup);
        setBasis(basis);
        setError('');
        if (jobPending(report) || jobPending(cleanup))
          timer = setTimeout(read, 1250);
      } catch (err) {
        if (!signal.aborted)
          setError(err instanceof Error ? err.message : '收敛记录读取失败');
      }
    };
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [snapshot, enabled, canRun, revision]);
  return { review, plan, basis, error, reload };
}
