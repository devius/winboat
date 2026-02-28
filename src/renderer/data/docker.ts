import { type BridgeNetworkConfig, type ComposeConfig } from "../../types";
import { RESTART_ON_FAILURE } from "../lib/constants";

export const DOCKER_DEFAULT_COMPOSE: ComposeConfig = {
    name: "winboat",
    volumes: {
        data: null,
    },
    services: {
        windows: {
            image: "ghcr.io/dockur/windows:5.14",
            container_name: "WinBoat",
            environment: {
                VERSION: "11",
                RAM_SIZE: "4G",
                CPU_CORES: "4",
                DISK_SIZE: "64G",
                USERNAME: "MyWindowsUser",
                PASSWORD: "MyWindowsPassword",
                HOME: "${HOME}",
                LANGUAGE: "English",
                USER_PORTS: "7148",
                HOST_PORTS: "7149",
                ARGUMENTS: "-qmp tcp:0.0.0.0:7149,server,wait=off",
            },
            cap_add: ["NET_ADMIN"],
            privileged: true,
            ports: [
                "127.0.0.1:47270-47279:8006", // VNC Web Interface
                "127.0.0.1:47280-47289:7148", // Winboat Guest Server API
                "127.0.0.1:47290-47299:7149", // QEMU QMP Port
                "127.0.0.1:47300-47309:3389/tcp", // RDP
                "127.0.0.1:47310-47319:3389/udp", // RDP
            ],
            stop_grace_period: "120s",
            restart: RESTART_ON_FAILURE,
            volumes: [
                "data:/storage",
                "${HOME}:/shared",
                "/dev/bus/usb:/dev/bus/usb", // QEMU Dynamic USB Passthrough
                "./oem:/oem",
            ],
            devices: ["/dev/kvm"],
        },
    },
};

export function createDockerBridgeCompose(bridge: BridgeNetworkConfig): ComposeConfig {
    const compose: ComposeConfig = {
        ...DOCKER_DEFAULT_COMPOSE,
        networks: {
            winboat_macvlan: {
                driver: "macvlan",
                driver_opts: {
                    parent: bridge.parentInterface,
                },
                ipam: {
                    config: [
                        {
                            subnet: bridge.subnet,
                            gateway: bridge.gateway,
                        },
                    ],
                },
            },
        },
        services: {
            windows: {
                ...DOCKER_DEFAULT_COMPOSE.services.windows,
                environment: {
                    ...DOCKER_DEFAULT_COMPOSE.services.windows.environment,
                    DHCP: bridge.ipAssignment === "dhcp" ? "Y" : "N",
                },
                ports: [],
                networks: bridge.ipAssignment === "static" && bridge.staticIP
                    ? { winboat_macvlan: { ipv4_address: bridge.staticIP } }
                    : { winboat_macvlan: {} },
            },
        },
    };

    return compose;
}
