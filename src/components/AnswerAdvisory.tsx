import { ADVISORY_UNAVAILABLE, type AnswerAdvisory as Advisory } from "@/lib/answerAdvisory";

export default function AnswerAdvisory({ advisory, requested }: { advisory?: Advisory; requested?: boolean }) {
  if (!advisory) return null;
  if (advisory.status === "pending") {
    return requested ? <p role="status" className="mt-2 text-xs">正在检查公式…</p> : null;
  }
  if (advisory.status === "unavailable") {
    return requested ? <p role="status" className="mt-2 text-xs">{ADVISORY_UNAVAILABLE}</p> : null;
  }
  const { report } = advisory;
  if (report.status !== "issues") {
    if (!requested) return null;
    return <p role="status" className="mt-2 text-xs">{report.status === "unchecked"
      ? "这条回答没有可检查的公式。"
      : "没发现公式缺少变量或适用条件。"}</p>;
  }
  const title = `公式检查发现 ${report.findings.length} 处需要确认`;
  return <details className="mt-3 rounded-lg border border-current/20 p-2 text-xs" data-advisory-status={report.status}>
    <summary className="cursor-pointer">{title}</summary>
    <p className="mt-2">这项检查只看公式是否缺少变量或适用条件。</p>
    {report.findings.map((finding, index) => <section className="mt-3" key={index}>
      <p className="font-medium">{finding.title}</p>
      <p>{finding.details}</p>
      <pre className="my-2 whitespace-pre-wrap break-words text-xs">{finding.quote}</pre>
      {finding.source_ids.map(id => <p key={id}>依据：{report.sources.find(source => source.id === id)?.title}</p>)}
    </section>)}
    {report.sources.map(source => <section key={source.id} className="mt-3">
      <a href={source.url} target="_blank" rel="noopener noreferrer" className="underline break-all">{source.title}</a>
      <p className="mt-1">{source.excerpt}</p>
      <p className="mt-1">适用条件：{source.assumptions}</p>
    </section>)}
  </details>;
}
