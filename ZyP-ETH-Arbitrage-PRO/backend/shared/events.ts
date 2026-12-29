import { EventEmitter } from "node:events";
import type { Opportunity } from "./types.js";

export type AlertType =
  | "BOT_STARTED" | "BOT_STOPPED" | "OPPORTUNITY_DETECTED" | "HIGH_PROFIT_OPPORTUNITY" | "TRADE_EXECUTED" | "TRADE_FAILED" | "FLASH_LOAN_REPAID"
  | "LOW_LIQUIDITY" | "GAS_TOO_EXPENSIVE" | "RPC_ERROR" | "SECURITY_ALERT" | "EMERGENCY_STOP" | "SERVICE_DOWN" | "SERVICE_RECOVERED";
export type Severity = "info" | "warning" | "critical";
export interface SystemEvent { type: AlertType; severity: Severity; message: string; data?: Record<string, unknown>; at: number }

interface Events { system: [SystemEvent]; opportunity: [Opportunity]; market: [] }

/** Magistrala interna: modulele nu se apeleaza direct intre ele pentru notificari. */
export class Bus extends EventEmitter<Events> {
  notify(type: AlertType, severity: Severity, message: string, data?: Record<string, unknown>) {
    this.emit("system", { type, severity, message, data, at: Date.now() });
  }
}
