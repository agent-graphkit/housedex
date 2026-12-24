// The container's health check: caid answers on loopback. Exit code 0 is healthy.
import { CaidClient, findWorkspace, operation } from "@graphkit/core/api";

try {
  const { status } = await new CaidClient({ workspace: findWorkspace()! }).call(operation("workspace.get"));
  if (status !== 200) throw new Error(`caid answered ${status}.`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
