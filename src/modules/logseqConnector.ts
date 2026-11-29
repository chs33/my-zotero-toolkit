import { getPref } from "../utils/prefs";
import {
  LOGSEQ_COLLECTION_QUERY,
  LogseqCollectionLink,
  parseLogseqCollectionLinks,
} from "./logseqCollectionLinks";

interface CLIProcess {
  stdout: { readString(): Promise<string> };
  stderr: { readString(): Promise<string> };
  wait(): Promise<{ exitCode: number }>;
  kill(timeout?: number): Promise<unknown>;
}

export interface LogseqConfig {
  graph: string;
  property: string;
  cliPath: string;
}

export function getLogseqConfig(): LogseqConfig {
  return {
    graph: getPref("logseqGraph").trim() || "logseq-notes",
    property: getPref("logseqProperty").trim() || "Zotero Collection",
    cliPath: getPref("logseqCLIPath").trim(),
  };
}

export class LogseqConnector {
  private cache?: {
    key: string;
    expires: number;
    links: LogseqCollectionLink[];
  };
  private pending = new Map<string, Promise<LogseqCollectionLink[]>>();
  private processes = new Set<CLIProcess>();
  private closed = false;

  async getLinks(config: LogseqConfig, refresh = false) {
    const key = JSON.stringify(config);
    if (
      !refresh &&
      this.cache?.key === key &&
      this.cache.expires > Date.now()
    ) {
      return this.cache.links;
    }
    const existing = this.pending.get(key);
    if (existing) return existing;

    const request = this.query(config).then((links) => {
      if (!this.closed) {
        this.cache = { key, expires: Date.now() + 15000, links };
      }
      return links;
    });
    this.pending.set(key, request);
    try {
      return await request;
    } finally {
      this.pending.delete(key);
    }
  }

  shutdown() {
    this.closed = true;
    for (const process of this.processes) void process.kill(0);
    this.processes.clear();
    this.cache = undefined;
  }

  private async query(config: LogseqConfig): Promise<LogseqCollectionLink[]> {
    const { Subprocess } = ChromeUtils.importESModule(
      "resource://gre/modules/Subprocess.sys.mjs",
    );
    let command = config.cliPath;
    if (!command) {
      const home = Services.dirsvc.get("Home", Ci.nsIFile).path;
      const candidate = PathUtils.join(home, ".local", "bin", "logseq");
      command = (await IOUtils.exists(candidate))
        ? candidate
        : await Subprocess.pathSearch("logseq");
    }
    if (this.closed) throw new Error("Logseq connection closed");

    // Pass an argument vector directly to the process. Graph/property names
    // and query text never pass through a shell.
    const process: CLIProcess = await Subprocess.call({
      command,
      arguments: [
        "query",
        "--graph",
        config.graph,
        "--query",
        LOGSEQ_COLLECTION_QUERY,
        "--inputs",
        JSON.stringify([config.property.toLowerCase()]),
        "--output",
        "json",
        "--timeout-ms",
        "10000",
      ],
      stderr: "pipe",
    });
    this.processes.add(process);
    if (this.closed) void process.kill(0);
    const timer = setTimeout(() => void process.kill(0), 15000);
    try {
      const [stdout, stderr, result] = await Promise.all([
        this.readAll(process.stdout),
        this.readAll(process.stderr),
        process.wait(),
      ]);
      if (result.exitCode !== 0) {
        throw new Error(
          stderr.trim() || "Logseq CLI query failed or timed out",
        );
      }
      return parseLogseqCollectionLinks(stdout);
    } finally {
      clearTimeout(timer);
      this.processes.delete(process);
    }
  }

  private async readAll(pipe: CLIProcess["stdout"]): Promise<string> {
    let text = "";
    for (;;) {
      const chunk = await pipe.readString();
      if (!chunk) return text;
      text += chunk;
    }
  }
}
