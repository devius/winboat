import { execFileAsync } from "./exec-helper";
import { CommonPorts } from "./containers/common";

const PROXY_CONTAINER_NAME = "winboat-proxy";
const PROXY_IMAGE = "alpine/socat:latest";

/**
 * Ports that need to be forwarded from the sidecar proxy to the Windows container.
 * The proxy listens on these ports and forwards to the Windows container's IP.
 */
const FORWARDED_PORTS = [
    { host: CommonPorts.NOVNC, container: CommonPorts.NOVNC, proto: "TCP4" },
    { host: CommonPorts.API, container: CommonPorts.API, proto: "TCP4" },
    { host: CommonPorts.QMP, container: CommonPorts.QMP, proto: "TCP4" },
    { host: CommonPorts.RDP, container: CommonPorts.RDP, proto: "TCP4" },
] as const;

/**
 * Builds socat command arguments for forwarding multiple ports.
 * Each port gets a socat process running in the background, with the last one in the foreground.
 */
function buildSocatEntrypoint(containerIP: string): string[] {
    const cmds = FORWARDED_PORTS.map(
        (p) => `socat ${p.proto}-LISTEN:${p.host},fork,reuseaddr ${p.proto}:${containerIP}:${p.container}`,
    );
    // Run all but the last in the background, last in foreground to keep container alive
    const bgCmds = cmds.slice(0, -1).map((c) => `${c} &`);
    const fgCmd = cmds[cmds.length - 1];
    return ["sh", "-c", [...bgCmds, fgCmd].join(" && ")];
}

/**
 * Returns the compose service definition for the sidecar proxy container.
 * This container runs on the host network and forwards traffic to the Windows container
 * on the macvlan network, eliminating the need for a root-level macvlan shim interface.
 */
export function createProxySidecarService(containerIP: string) {
    return {
        image: PROXY_IMAGE,
        container_name: PROXY_CONTAINER_NAME,
        entrypoint: buildSocatEntrypoint(containerIP),
        network_mode: "host",
        restart: "no" as const,
        depends_on: ["windows"],
    };
}

/**
 * Returns the compose service definition for the sidecar proxy container
 * when the container IP is not yet known (DHCP mode).
 * A placeholder entrypoint is used; the proxy will be started separately
 * once the Windows container IP is resolved.
 */
export function createProxySidecarServiceDeferred() {
    return {
        image: PROXY_IMAGE,
        container_name: PROXY_CONTAINER_NAME,
        // Placeholder — will be replaced once container IP is known
        entrypoint: ["sh", "-c", "echo 'waiting for IP' && sleep infinity"],
        network_mode: "host",
        restart: "no" as const,
        depends_on: ["windows"],
    };
}

/**
 * Starts (or restarts) the sidecar proxy container with the correct target IP.
 * Used after the Windows container has started and its IP is known.
 */
export async function startProxyContainer(
    executableAlias: string,
    containerIP: string,
): Promise<void> {
    // Stop any existing proxy
    await stopProxyContainer(executableAlias);

    const entrypoint = buildSocatEntrypoint(containerIP);
    const args = [
        "run", "-d",
        "--name", PROXY_CONTAINER_NAME,
        "--network", "host",
        "--restart", "no",
        PROXY_IMAGE,
        ...entrypoint,
    ];

    await execFileAsync(executableAlias, args);
}

/**
 * Stops and removes the sidecar proxy container.
 * Safe to call even if the proxy is not running.
 */
export async function stopProxyContainer(executableAlias: string): Promise<void> {
    try {
        await execFileAsync(executableAlias, ["rm", "-f", PROXY_CONTAINER_NAME]);
    } catch {
        // Container may not exist — ignore
    }
}

/** Derive a shim IP from the subnet. Uses .254 of the subnet (e.g. 192.168.1.0/24 → 192.168.1.254) */
export function deriveShimIP(subnet: string): string {
    const [base] = subnet.split("/");
    const octets = base.split(".").map(Number);
    octets[3] = 254;
    return octets.join(".");
}
