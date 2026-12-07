/**
 * Choosing the address a phone on the same network should use to reach this computer ("LAN mode").
 * Pure: it takes the interface table (what `os.networkInterfaces()` returns) so it can be tested on any machine.
 */
export interface NetIf {
  address: string;
  family: string | number;
  internal: boolean;
}
export interface LanCandidate {
  address: string;
  /** the adapter name, e.g. "Wi-Fi", "Ethernet", "vEthernet (WSL)" */
  name: string;
  /** why it ranks where it does */
  kind: 'home-or-office' | 'private' | 'virtual' | 'other';
}

export const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

const VIRTUAL = /(vethernet|virtualbox|vmware|vmnet|docker|wsl|hyper-v|loopback|tailscale|zerotier|utun|veth|br-|tun\d|tap\d|vboxnet)/i;

/**
 * Host-only and bridge networks that virtual machines and containers create. Their adapters often have an ordinary name
 * ("Ethernet 3") but a phone cannot reach them: VirtualBox host-only 192.168.56.x, docker-machine 192.168.99.x,
 * libvirt 192.168.122.x, Docker 172.17.x.x.
 */
const VIRTUAL_SUBNETS = [/^192\.168\.56\./, /^192\.168\.99\./, /^192\.168\.122\./, /^172\.17\./];
/** Names that are almost certainly the Wi-Fi the phone is on. */
const WIFI_NAME = /(wi-?fi|wlan|wireless|airport|^en0$|^wlp)/i;

/** Addresses a phone cannot use: loopback, link-local (169.254), unspecified, multicast, IPv6. */
function usableV4(i: NetIf): boolean {
  const fam = i.family === 4 || i.family === 'IPv4';
  if (!fam || i.internal || !IPV4.test(i.address)) return false;
  const [a, b] = i.address.split('.').map(Number) as [number, number];
  if (a === 127 || a === 0 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  return true;
}

function isPrivate(addr: string): boolean {
  const [a, b] = addr.split('.').map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Best guess first. Virtual adapters (WSL, Hyper-V, Docker, VPN) rank last: a phone cannot reach those. */
export function lanCandidates(table: Record<string, NetIf[] | undefined>): LanCandidate[] {
  const out: (LanCandidate & { rank: number })[] = [];
  for (const [name, list] of Object.entries(table)) {
    for (const i of list ?? []) {
      if (!usableV4(i)) continue;
      const virtual = VIRTUAL.test(name) || VIRTUAL_SUBNETS.some((r) => r.test(i.address));
      const priv = isPrivate(i.address);
      const kind: LanCandidate['kind'] = virtual ? 'virtual' : priv && i.address.startsWith('192.168.') ? 'home-or-office' : priv ? 'private' : 'other';
      // Wi-Fi adapters come first among equals: with Ethernet, VPN and VM adapters present, Wi-Fi is the one a phone shares.
      const rank = virtual ? 3 : (kind === 'home-or-office' ? 0 : kind === 'private' ? 1 : 2) - (WIFI_NAME.test(name) ? 0.5 : 0);
      out.push({ address: i.address, name, kind, rank });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _r, ...c }) => c);
}

export type DevMode = 'local' | 'lan' | 'expose';
/**
 * Which address each dev server listens on. `scripts/dev.mts` uses exactly this, so the test below is a test of what
 * `npm run dev` does: in LAN mode only the preview (share links) is reachable from the network.
 */
export function devBinds(mode: DevMode): { web: string; api: string; preview: string } {
  const loop = '127.0.0.1';
  if (mode === 'expose') return { web: '0.0.0.0', api: '0.0.0.0', preview: '0.0.0.0' };
  if (mode === 'lan') return { web: loop, api: loop, preview: '0.0.0.0' };
  return { web: loop, api: loop, preview: loop };
}
