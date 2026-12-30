import { describe, expect, it, beforeEach } from 'vitest';
import {
  averageLatencyMs,
  clearModelStats,
  estimateCostUsd,
  estimateTokens,
  getModelStats,
  recordModelOutcome,
  resetModelStatsForTests,
  successRate,
} from './modelStats';

describe('modelStats', () => {
  beforeEach(() => {
    resetModelStatsForTests();
    clearModelStats();
  });

  it('estima tokens y coste por modelo', () => {
    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(400)).toBe(100);
    expect(estimateCostUsd('llama3.2:3b', 1000, 1000)).toBe(0);
    expect(estimateCostUsd('gpt-5', 1_000_000, 0)).toBeGreaterThan(0);
  });

  it('acumula peticiones, latencias y tasa de éxito', () => {
    recordModelOutcome({
      accountId: 'acc1',
      providerId: 'openrouter',
      accountName: 'OpenRouter',
      model: 'm1',
      ok: true,
      latencyMs: 1200,
      inputChars: 400,
      outputChars: 800,
    });
    recordModelOutcome({
      accountId: 'acc1',
      providerId: 'openrouter',
      accountName: 'OpenRouter',
      model: 'm1',
      ok: false,
      latencyMs: 800,
    });
    const [stat] = getModelStats();
    expect(stat.requests).toBe(2);
    expect(stat.successes).toBe(1);
    expect(stat.failures).toBe(1);
    expect(averageLatencyMs(stat)).toBe(1000);
    expect(successRate(stat)).toBe(50);
    expect(stat.inputTokens).toBe(100);
    expect(stat.outputTokens).toBe(200);
  });

  it('separa métricas por cuenta y modelo', () => {
    recordModelOutcome({ accountId: 'a', providerId: 'p', accountName: 'A', model: 'm1', ok: true, latencyMs: 100 });
    recordModelOutcome({ accountId: 'b', providerId: 'p', accountName: 'B', model: 'm1', ok: true, latencyMs: 300 });
    expect(getModelStats()).toHaveLength(2);
    clearModelStats();
    expect(getModelStats()).toHaveLength(0);
  });
});
