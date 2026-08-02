import type { AgentLimitApi } from "../shared/types";

declare global {
  interface Window {
    agentLimit: AgentLimitApi;
  }
}

export {};
