export const nativeModel = "DeepSeek-V4.1-Flash-1214-W8A8";
type Usage = {prompt_tokens:number;completion_tokens:number};
const empty = () => ({requests:0, completed:0, measured:0, prompt:0, output:0,
  ttft_ms:0, decode:0, tpot_ms:0});
type Totals = ReturnType<typeof empty>;

// One process behind the active switch. Retain only bounded, per-second totals.
export class NativeWindow {
  private slots = new Array<{at:number; oldest:number; sums:Totals}>(300);
  private active = 0;
  private readonly since: number;

  constructor(private readonly clock = () => Math.floor(Date.now()/1000)) {
    this.since = clock();
  }

  begin() {
    const started = this.clock();
    this.active++;
    let done = false;
    return (ok:boolean, first?:number, last?:number, usage?:Usage) => {
      if (done) return;
      done = true;
      this.active--;
      const at = this.clock(), index = at % this.slots.length;
      if (this.slots[index]?.at !== at)
        this.slots[index] = {at, oldest:started, sums:empty()};
      const slot = this.slots[index], s = slot.sums;
      slot.oldest = Math.min(slot.oldest, started);
      s.requests++;
      if (!ok || first === undefined) return;
      s.completed++;
      s.ttft_ms += first;
      if (!usage) return;
      s.measured++;
      s.prompt += usage.prompt_tokens;
      s.output += usage.completion_tokens;
      if (last !== undefined && last > first && usage.completion_tokens > 1) {
        s.decode++;
        s.tpot_ms += (last-first)/(usage.completion_tokens-1);
      }
    };
  }

  sample() {
    const at = this.clock(), sums = empty();
    let oldest = at;
    for (const row of this.slots) {
      if (!row || row.at <= at-300 || row.at > at) continue;
      oldest = Math.min(oldest, row.oldest);
      for (const key of Object.keys(sums) as (keyof Totals)[]) sums[key] += row.sums[key];
    }
    return {at, since:this.since, oldest, active:this.active, ...sums};
  }

  prometheus(site?:string) {
    if (!site || !/^[0-9]{4}$/.test(site)) return "";
    const labels = '{site="'+site+'",model="'+nativeModel+'"}';
    return Object.entries(this.sample()).map(([key,v]) =>
      'gennova_native_chat_window_'+key+labels+' '+v+'\n').join("");
  }
}
