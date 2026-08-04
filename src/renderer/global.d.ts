import type { AgentLimitApi } from "../shared/types";

declare global {
  interface Window {
    agentLimit: AgentLimitApi;
    agentLimitWidget?: { setHeight: (height: number) => Promise<void> };
  }
}

export {};
