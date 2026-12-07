import { describe, expect, it } from 'vitest';
import { IPV4, devBinds, lanCandidates } from '../src/net.ts';

const v4 = (address: string, internal = false) => ({ address, family: 'IPv4', internal });
describe('which address a phone should use', () => {
  it('prefers the home or office network over virtual adapters', () => {
    const c = lanCandidates({
      lo: [v4('127.0.0.1', true)],
      'vEthernet (WSL)': [v4('172.28.64.1')],
      'Wi-Fi': [v4('192.168.1.23')],
      Docker: [v4('172.17.0.1')],
    });
    expect(c.map((x) => x.address)).toEqual(['192.168.1.23', '172.28.64.1', '172.17.0.1']);
    expect(c[0]).toMatchObject({ name: 'Wi-Fi', kind: 'home-or-office' });
    expect(c[1]!.kind).toBe('virtual');
  });
  it("a Windows laptop with WSL, VirtualBox and Wi-Fi: picks the Wi-Fi address, not VirtualBox's ordinary-looking 192.168.56.1", () => {
    // The real adapter table from a user's ipconfig (2026-12-07): the VirtualBox adapter is simply called "Ethernet 3".
    const c = lanCandidates({
      'vEthernet (WSL (Hyper-V firewall))': [v4('172.24.240.1')],
      'Ethernet 3': [v4('192.168.56.1')],
      'WiFi 2': [v4('192.168.1.76')],
    });
    expect(c.map((x) => x.address)).toEqual(['192.168.1.76', '172.24.240.1', '192.168.56.1']);
    expect(c.find((x) => x.address === '192.168.56.1')!.kind).toBe('virtual');
  });
  it('a Wi-Fi adapter outranks Ethernet on the same kind of range', () => {
    const c = lanCandidates({ Ethernet: [v4('192.168.0.9')], 'Wi-Fi': [v4('192.168.1.5')] });
    expect(c.map((x) => x.address)).toEqual(['192.168.1.5', '192.168.0.9']);
  });
  it('ranks other private ranges above public ones, and 10.x above a VPN-like name', () => {
    const c = lanCandidates({ Ethernet: [v4('10.0.4.9')], Other: [v4('100.64.0.2')], 'Tailscale': [v4('10.99.0.1')] });
    expect(c.map((x) => x.address)).toEqual(['10.0.4.9', '100.64.0.2', '10.99.0.1']);
  });
  it('never offers loopback, link-local, multicast, IPv6 or internal interfaces', () => {
    const c = lanCandidates({
      lo: [v4('127.0.0.1', true)],
      eth0: [v4('169.254.0.21'), { address: 'fe80::1', family: 'IPv6', internal: false }, v4('224.0.0.1'), v4('0.0.0.0'), v4('10.1.1.1', true)],
      numeric: [{ address: '192.168.0.5', family: 4, internal: false }],
    });
    expect(c.map((x) => x.address)).toEqual(['192.168.0.5']);
  });
  it('is empty when there is no network', () => {
    expect(lanCandidates({})).toEqual([]);
    expect(lanCandidates({ eth0: undefined })).toEqual([]);
  });
  it('IPV4 accepts only dotted quads', () => {
    for (const ok of ['192.168.1.2', '10.0.0.1', '255.255.255.255']) expect(IPV4.test(ok), ok).toBe(true);
    for (const bad of ['256.1.1.1', '1.2.3', '1.2.3.4.5', 'localhost', '1.2.3.4:80', '1.2.3.4/x', ' 1.2.3.4', '']) expect(IPV4.test(bad), bad).toBe(false);
  });
});

describe('what each dev mode puts on the network', () => {
  it('local: nothing. LAN: only the preview. expose: everything (development only)', () => {
    expect(devBinds('local')).toEqual({ web: '127.0.0.1', api: '127.0.0.1', preview: '127.0.0.1' });
    expect(devBinds('lan')).toEqual({ web: '127.0.0.1', api: '127.0.0.1', preview: '0.0.0.0' });
    expect(devBinds('expose')).toEqual({ web: '0.0.0.0', api: '0.0.0.0', preview: '0.0.0.0' });
  });
});
