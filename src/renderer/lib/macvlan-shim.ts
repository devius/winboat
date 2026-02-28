import { execFileAsync } from "./exec-helper";

const SHIM_NAME = "winboat-shim";

export async function createMacvlanShim(
    parentInterface: string,
    shimIP: string,
    containerIP: string,
): Promise<void> {
    // 1. Create macvlan sub-interface on the host
    await execFileAsync("pkexec", [
        "ip", "link", "add", SHIM_NAME, "link", parentInterface, "type", "macvlan", "mode", "bridge",
    ]);
    // 2. Assign a /32 address so it doesn't clash with the subnet
    await execFileAsync("pkexec", [
        "ip", "addr", "add", `${shimIP}/32`, "dev", SHIM_NAME,
    ]);
    // 3. Bring the interface up
    await execFileAsync("pkexec", [
        "ip", "link", "set", SHIM_NAME, "up",
    ]);
    // 4. Route traffic to the container IP through the shim
    await execFileAsync("pkexec", [
        "ip", "route", "add", `${containerIP}/32`, "dev", SHIM_NAME,
    ]);
}

export async function removeMacvlanShim(): Promise<void> {
    // Deleting the link removes the address and routes automatically
    try {
        await execFileAsync("pkexec", ["ip", "link", "del", SHIM_NAME]);
    } catch {
        // Interface may already be gone — ignore
    }
}

export function shimExists(): Promise<boolean> {
    // Reading link state doesn't require root
    return execFileAsync("ip", ["link", "show", SHIM_NAME])
        .then(() => true)
        .catch(() => false);
}

/** Derive a shim IP from the subnet. Uses .254 of the subnet (e.g. 192.168.1.0/24 → 192.168.1.254) */
export function deriveShimIP(subnet: string): string {
    const [base] = subnet.split("/");
    const octets = base.split(".").map(Number);
    octets[3] = 254;
    return octets.join(".");
}
