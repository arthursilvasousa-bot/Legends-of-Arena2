export const UFW_RULE_COMMENT = 'loa-dist-firewall-02eb';

export interface EligibleInterface {
  readonly name: string;
  readonly subnetCidr: string;
}

export interface UfwRulePlan {
  readonly command: string[];
  readonly interface: string;
  readonly subnetCidr: string;
  readonly port: number;
  readonly comment: string;
}

const DOCKER_PREFIXES = ['docker', 'br-', 'veth', 'virbr', 'vmnet', 'tun', 'tap'];

export function isVirtualOrDockerInterface(name: string): boolean {
  const n = name.toLowerCase();
  return DOCKER_PREFIXES.some((p) => n.startsWith(p));
}

export function ipv4ToCidr(ip: string, prefixLength: number): string | null {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return null;
  if (prefixLength < 0 || prefixLength > 32) return null;
  const mask = prefixLength === 0 ? 0 : (~0 << (32 - prefixLength)) >>> 0;
  const packed =
    ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
  const net = packed & mask;
  const b0 = (net >>> 24) & 255;
  const b1 = (net >>> 16) & 255;
  const b2 = (net >>> 8) & 255;
  const b3 = net & 255;
  return `${b0}.${b1}.${b2}.${b3}/${prefixLength}`;
}

export function buildMobileLanUfwRule(
  iface: EligibleInterface,
  port = 3001
): UfwRulePlan {
  const command = [
    'ufw',
    'allow',
    'in',
    'on',
    iface.name,
    'from',
    iface.subnetCidr,
    'to',
    'any',
    'port',
    String(port),
    'proto',
    'tcp',
    'comment',
    UFW_RULE_COMMENT,
  ];
  return {
    command,
    interface: iface.name,
    subnetCidr: iface.subnetCidr,
    port,
    comment: UFW_RULE_COMMENT,
  };
}

export function ruleAlreadyPresent(existingLines: string[], plan: UfwRulePlan): boolean {
  const portToken = `port ${plan.port}`;
  return existingLines.some(
    (line) =>
      line.includes(portToken) &&
      line.includes(plan.interface) &&
      line.includes(plan.subnetCidr) &&
      line.includes(plan.comment)
  );
}

export function validateEligibleInterface(iface: EligibleInterface): string | null {
  if (!iface.name || isVirtualOrDockerInterface(iface.name)) {
    return 'Interface de rede inválida ou virtual.';
  }
  if (!iface.subnetCidr.includes('/')) return 'Sub-rede inválida.';
  const [base, len] = iface.subnetCidr.split('/');
  const prefix = Number(len);
  const cidr = ipv4ToCidr(base ?? '', prefix);
  if (!cidr) return 'Sub-rede inválida.';
  return null;
}

export function formatUfwPlanForUser(plan: UfwRulePlan): string {
  return `sudo ${plan.command.join(' ')}`;
}