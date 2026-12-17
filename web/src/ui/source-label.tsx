export type RunSource = "sim" | "live";
export const SOURCE_LABEL: Record<RunSource, string> = { sim: "Simulated run", live: "Real calls" };

/**
 * Says what the data is (spec §3.7). Always visible beside the run it describes; the word comes only from the data's
 * `source`, unless the caller knows more about the run (a Try it phone run: one real call among simulated ones) and says it.
 */
export function SourceLabel({ source, className, label }: { source: RunSource; className?: string; label?: string }) {
  return <span className={className} data-source={source}>{label ?? SOURCE_LABEL[source]}</span>;
}
