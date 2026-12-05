import { describe, expect, it, mock } from "bun:test";
import { coveragePercent, main, projectTarget, totalsFromLcov } from "./coverage-gate";

const lcov = (file: string, ...body: string[]) =>
  [`SF:${file}`, ...body, "end_of_record"].join("\n");

describe("totalsFromLcov", () => {
  it.each([
    [
      "実行された行は hit、0 回の行は miss",
      [lcov("a.ts", "DA:1,3", "DA:2,0")],
      { hits: 1, misses: 1, partials: 0 },
    ],
    [
      "通っていない分岐がある実行行は partial（未実行行は miss のまま）",
      [
        lcov(
          "a.ts",
          "DA:1,1",
          "DA:2,1",
          "DA:3,0",
          "BRDA:1,0,0,1",
          "BRDA:1,0,1,0",
          "BRDA:2,0,0,1",
          "BRDA:3,0,0,-"
        ),
      ],
      { hits: 1, misses: 1, partials: 1 },
    ],
    [
      "同じファイルが複数のレポートにあれば行ごとにまとめ、どちらかで実行されていれば hit",
      [lcov("a.ts", "DA:1,0", "DA:2,0"), lcov("a.ts", "DA:1,2")],
      { hits: 1, misses: 1, partials: 0 },
    ],
    [
      "別ファイルは合算し、CRLF の改行も読める",
      [lcov("a.ts", "DA:1,1").replaceAll("\n", "\r\n"), lcov("b.ts", "DA:1,0")],
      { hits: 1, misses: 1, partials: 0 },
    ],
  ])("%s", (_label, reports, expected) => {
    expect(totalsFromLcov(reports)).toEqual(expected);
  });
});

describe("coveragePercent", () => {
  it.each([
    [{ hits: 930, misses: 7, partials: 18 }, 97.38],
    [{ hits: 2, misses: 1, partials: 0 }, 66.66],
    [{ hits: 4, misses: 0, partials: 0 }, 100],
  ])("%o → %d%（小数 2 桁で切り捨て）", (totals, expected) => {
    expect(coveragePercent(totals)).toBe(expected);
  });

  it("対象行がなければ例外にする", () => {
    expect(() => coveragePercent({ hits: 0, misses: 0, partials: 0 })).toThrow(
      "対象行がありません"
    );
  });
});

describe("projectTarget", () => {
  it.each([
    ["80%", 80],
    ["72.5%", 72.5],
  ])("target: %s → %d", (target, expected) => {
    expect(
      projectTarget(
        `coverage:\n  status:\n    project:\n      default:\n        target: ${target}\n`
      )
    ).toBe(expected);
  });

  it.each([
    ["target がない", "coverage:\n  status:\n    project: {}\n"],
    [
      "auto（基準を固定していない）",
      "coverage:\n  status:\n    project:\n      default:\n        target: auto\n",
    ],
  ])("%s → 例外にする", (_label, yaml) => {
    expect(() => projectTarget(yaml)).toThrow("target を読めません");
  });

  it("リポジトリの codecov.yml から基準を読める", async () => {
    expect(projectTarget(await Bun.file("codecov.yml").text())).toBeGreaterThan(0);
  });
});

describe("main", () => {
  const config = "coverage:\n  status:\n    project:\n      default:\n        target: 80%\n";
  const files: Record<string, string> = {
    "codecov.yml": config,
    "server.info": lcov("s.ts", "DA:1,1", "DA:2,1", "DA:3,1", "DA:4,1"),
    "client.info": lcov("c.ts", "DA:1,1", "DA:2,0"),
  };
  const readText = async (path: string) => {
    const text = files[path];
    if (text === undefined) throw new Error(`ENOENT: ${path}`);
    return text;
  };

  it("全レポートの合計が基準以上なら結果を出力する", async () => {
    const log = mock((_message: string) => {});
    await main(["codecov.yml", "server.info", "client.info"], { readText, log });
    expect(log).toHaveBeenCalledWith(
      "project coverage 83.33%（基準 80%、hits 5 / misses 1 / partials 0）"
    );
  });

  it("基準を下回れば例外にする", async () => {
    await expect(main(["codecov.yml", "client.info"], { readText, log: () => {} })).rejects.toThrow(
      "project coverage 50%（基準 80%、hits 1 / misses 1 / partials 0） が基準を下回りました。"
    );
  });

  it.each([
    ["引数なし", []],
    ["lcov の指定なし", ["codecov.yml"]],
  ])("%s → 使い方を示して失敗する", async (_label, args) => {
    await expect(main(args, { readText })).rejects.toThrow("使い方");
  });

  it("lcov が読めなければ失敗する（欠けたレポートを無視しない）", async () => {
    await expect(main(["codecov.yml", "missing.info"], { readText })).rejects.toThrow("ENOENT");
  });
});
