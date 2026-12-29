// The container's health check: graphkitd answers on loopback. Exit code 0 is healthy.
import { GraphkitdClient, findWorkspace, operation } from "@agent-graphkit/core/api";

try {
  const { status } = await new GraphkitdClient({ workspace: findWorkspace()! }).call(operation("workspace.get"));
  if (status !== 200) throw new Error(`graphkitd answered ${status}.`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
