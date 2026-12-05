import { readFile } from "node:fs/promises";

// Codecov の無料プランは project のステータスを出さないため、同じ基準（codecov.yml の
// coverage.status.project.default.target）を CI で検査する。数え方も Codecov に合わせ、
// 分岐の一部しか通っていない行（partial）は未カバーとして扱う。

export interface LineTotals {
  hits: number;
  misses: number;
  partials: number;
}

interface LineState {
  count: number;
  untakenBranch: boolean;
}

// 同じファイルが複数の lcov に現れても二重に数えないよう、ファイル・行ごとにまとめる
export function totalsFromLcov(reports: string[]): LineTotals {
  const files = new Map<string, Map<number, LineState>>();
  for (const report of reports) {
    let lines: Map<number, LineState> | undefined;
    for (const raw of report.split(/\r?\n/)) {
      const [tag, value = ""] = raw.split(/:(.*)/s);
      if (tag === "SF") {
        lines = files.get(value) ?? new Map();
        files.set(value, lines);
      } else if (tag === "end_of_record") {
        lines = undefined;
      } else if (lines && tag === "DA") {
        const [line, count] = value.split(",").map(Number);
        const state = lines.get(line) ?? { count: 0, untakenBranch: false };
        lines.set(line, { ...state, count: Math.max(state.count, count) });
      } else if (lines && tag === "BRDA") {
        const [lineText, , , taken] = value.split(",");
        const line = Number(lineText);
        if (taken === "-" || taken === "0") {
          const state = lines.get(line) ?? { count: 0, untakenBranch: false };
          lines.set(line, { ...state, untakenBranch: true });
        }
      }
    }
  }

  const totals: LineTotals = { hits: 0, misses: 0, partials: 0 };
  for (const lines of files.values()) {
    for (const { count, untakenBranch } of lines.values()) {
      if (count === 0) totals.misses++;
      else if (untakenBranch) totals.partials++;
      else totals.hits++;
    }
  }
  return totals;
}

export function coveragePercent({ hits, misses, partials }: LineTotals): number {
  const total = hits + misses + partials;
  if (total === 0) throw new Error("カバレッジの対象行がありません（lcov が空です）。");
  return Math.floor((hits / total) * 10000) / 100;
}

export function projectTarget(codecovYaml: string): number {
  const config = Bun.YAML.parse(codecovYaml) as {
    coverage?: { status?: { project?: { default?: { target?: unknown } } } };
  };
  const target = config.coverage?.status?.project?.default?.target;
  const value = typeof target === "string" ? Number(target.replace(/%$/, "")) : Number.NaN;
  if (!Number.isFinite(value)) {
    throw new Error(
      `codecov.yml の coverage.status.project.default.target を読めません: ${String(target)}`
    );
  }
  return value;
}

export async function main(
  [configPath, ...lcovPaths]: string[],
  {
    readText = (path: string) => readFile(path, "utf8"),
    log = console.log,
  }: { readText?: (path: string) => Promise<string>; log?: (message: string) => void } = {}
): Promise<void> {
  if (!configPath || lcovPaths.length === 0) {
    throw new Error("使い方: coverage-gate.ts <codecov.yml> <lcov.info>...");
  }
  const target = projectTarget(await readText(configPath));
  const totals = totalsFromLcov(await Promise.all(lcovPaths.map(readText)));
  const percent = coveragePercent(totals);
  const summary = `project coverage ${percent}%（基準 ${target}%、hits ${totals.hits} / misses ${totals.misses} / partials ${totals.partials}）`;
  if (percent < target) throw new Error(`${summary} が基準を下回りました。`);
  log(summary);
}

if (import.meta.main) await main(process.argv.slice(2));
