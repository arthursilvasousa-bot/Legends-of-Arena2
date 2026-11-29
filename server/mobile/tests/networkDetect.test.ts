import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isEligibleLanIPv4, listEligibleIPv4 } from '../networkDetect';

describe('networkDetect', () => {
  it('filters docker and loopback', () => {
    const mock = {
      lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true, netmask: '', mac: '', cidr: '', scopeid: 0 }],
      docker0: [{ family: 'IPv4', address: '172.17.0.1', internal: false, netmask: '', mac: '', cidr: '', scopeid: 0 }],
      wlp2s0: [{ family: 'IPv4', address: '192.168.101.15', internal: false, netmask: '', mac: '', cidr: '', scopeid: 0 }],
    };
    const list = listEligibleIPv4(mock as NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]>);
    assert.deepEqual(list, ['192.168.101.15']);
    assert.equal(isEligibleLanIPv4('10.0.0.1'), true);
    assert.equal(isEligibleLanIPv4('8.8.8.8'), false);
  });
});