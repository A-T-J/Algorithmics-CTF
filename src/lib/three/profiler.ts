/**
 * GPU time per render pass (dev builds only), from WebGL2 timer queries. `mark("name")` closes the
 * previous pass and opens the next; `mark(null)` closes the last. Averages in ms are in `ms`.
 * Usage from the console: `__office.gpu.ms`.
 */
export function createGpuProfiler(gl: WebGL2RenderingContext) {
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const pending: { name: string; query: WebGLQuery }[] = [];
  const ms: Record<string, number> = {};
  let open = false;

  return {
    ms,
    mark(name: string | null) {
      if (!ext) return;
      if (open) gl.endQuery(ext.TIME_ELAPSED_EXT);
      open = false;
      if (name === null) return;
      const query = gl.createQuery();
      if (!query) return;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      pending.push({ name, query });
      open = true;
    },
    /** collect finished queries; call once per frame */
    poll() {
      if (!ext) return;
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {            // timings are garbage after a disjoint event
        for (const p of pending.splice(0)) gl.deleteQuery(p.query);
        return;
      }
      while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { name, query } = pending.shift()!;
        const t = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        ms[name] = ms[name] === undefined ? t : ms[name] * 0.95 + t * 0.05;
        gl.deleteQuery(query);
      }
    },
  };
}
