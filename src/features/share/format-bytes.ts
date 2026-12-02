import { formatBytes } from "@/contracts/format";

export function formatShareBytes(bytes: number): string {
  return formatBytes(bytes);
}
