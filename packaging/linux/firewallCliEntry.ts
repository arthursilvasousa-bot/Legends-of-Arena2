import os from 'node:os';
import { isEligibleLanIPv4 } from '../../server/mobile/networkDetect';
import {
  buildMobileLanUfwRule,
  formatUfwPlanForUser,
  isVirtualOrDockerInterface,
  ipv4ToCidr,
  UFW_RULE_COMMENT,
  validateEligibleInterface,
  type EligibleInterface,
} from './ufwAssistant';

function eligibleFromHost(): EligibleInterface[] {
  const out: EligibleInterface[] = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces() ?? {})) {
    if (!entries || isVirtualOrDockerInterface(name)) continue;
    for (const entry of entries) {
      if (entry.internal) continue;
      const fam = String(entry.family);
      if (fam !== 'IPv4' && fam !== '4') continue;
      if (!isEligibleLanIPv4(entry.address)) continue;
      const prefix =
        typeof entry.cidr === 'string' && entry.cidr.includes('/')
          ? Number(entry.cidr.split('/')[1])
          : 24;
      const cidr = ipv4ToCidr(entry.address, Number.isFinite(prefix) ? prefix : 24);
      if (!cidr) continue;
      out.push({ name, subnetCidr: cidr });
    }
  }
  return out;
}

async function main(): Promise<void> {
  const dry = process.env.LOA_FIREWALL_DRY_RUN === '1';
  const candidates = eligibleFromHost();
  if (candidates.length === 0) {
    console.error('Nenhuma interface LAN elegível encontrada. O jogo continua utilizável com teclado.');
    process.exit(1);
  }

  const iface = candidates.length === 1 ? candidates[0]! : candidates[0]!;
  const err = validateEligibleInterface(iface);
  if (err) {
    console.error(err);
    process.exit(1);
  }

  const plan = buildMobileLanUfwRule(iface);
  const cmdLine = formatUfwPlanForUser(plan);

  console.log('Legends of the Arena — assistente de firewall (somente porta mobile 3001).');
  console.log('O servidor do jogo permanece em loopback (porta 3000) e não será exposto.');
  console.log('');
  console.log('Regra proposta (requer confirmação administrativa manual):');
  console.log(cmdLine);
  console.log('');
  console.log(`Identificador da regra: ${UFW_RULE_COMMENT}`);
  console.log('');
  console.log(
    'Este assistente não executa sudo, não ativa o UFW e não modifica o firewall automaticamente.'
  );

  if (candidates.length > 1) {
    console.log('');
    console.log('Interfaces detectadas (selecione manualmente se necessário):');
    for (const c of candidates) {
      console.log(`  - ${c.name} (${c.subnetCidr})`);
    }
  }

  if (dry) {
    console.log('[dry-run] Nenhuma alteração no sistema.');
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});