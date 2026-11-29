import type { Dv360Row } from '@/engine/csv/dv360';
import { normalizeKey } from '@/engine/grouping/names';
import { sheetRound, sheetRoundUp, sumBlanks } from '@/engine/math/sheetMath';
import { TIMEOUT_CAMPAIGN_TYPE, type TimeOutConfig } from './config';
import { groupTimeOutCampaigns } from './names';

/** One campaign row of the TimeOut tab in the Campaign Tracker. Dates are Sheets serial numbers. */
export interface TimeOutTarget {
  readonly start: number | null;
  readonly end: number | null;
  /** "Clicks/View Target" column. */
  readonly clicks: number | null;
}

export interface TimeOutInput {
  readonly rows: readonly Dv360Row[];
  /** Keyed by normalizeKey(campaign name). */
  readonly targets: ReadonlyMap<string, TimeOutTarget>;
  /** TODAY() in the report's time zone, as a whole-day serial. */
  readonly today: number;
}

/**
 * One report row. Letters are the sheet columns; null = blank cell.
 * Every value mirrors the formula the sheet will hold, so the screen and the sheet agree.
 */
export interface TimeOutRow {
  readonly name: string; // A
  readonly campaignType: string; // B ("CPC" for now)
  readonly groupKey: string; // AB (hidden)
  readonly isChild: boolean; // a 2nd/3rd IO
  readonly isHead: boolean; // first row of its group (holds Budget/Profit/Margin)
  /** Last IO of its group. Every IO keeps its own figures; the clicks still to come are costed once, here. */
  readonly isLatest: boolean;
  readonly start: number | null; // C
  readonly end: number | null; // D
  /** E: main IO = tracker target. A 2nd/3rd IO = what is left for it: main Total − every earlier IO's clicks. */
  readonly totalClicks: number | null;
  /** F: Total Clicks + buffer, on every IO that has a Total. */
  readonly targetedClicks: number | null;
  readonly achievedClicks: number; // G
  readonly requiredClicks: number | null; // H
  readonly ctr: number | null; // I
  readonly impressions: number; // J
  /** Impressions that carry the Nova fee = impressions × the campaign's Nova %. */
  readonly novaImpressions: number;
  readonly nonNovaImpressions: number;
  /** The campaign's Nova % (first row only; the sheet cell is editable). */
  readonly novaShare: number | null;
  readonly impressionsNeeded: number | null; // K
  readonly impressionsTotal: number | null; // L
  readonly mediaCost: number; // M
  readonly fsFee: number | null; // N
  readonly novaFee: number | null; // O
  readonly budget: number | null; // P
  readonly netProfit: number | null; // Q
  readonly margin: number | null; // R
  readonly health: string; // S (clicks needed per day are shown here, e.g. "🔴 Critical | 28/day")
  readonly daysLeft: number | null; // T
  readonly comment: string; // U
  readonly projectedMediaCost: number | null; // V
  readonly projectedNetProfit: number | null; // W
  readonly projectedMargin: number | null; // X
  /** Y: this IO's own margin on the clicks it has delivered (clicks × CPC against its media, FS and Nova). */
  readonly ioMargin: number | null;
  /** Z (head row): the same for all IOs of the campaign together. */
  readonly overallMargin: number | null;
}

export interface TimeOutGroupResult {
  readonly key: string;
  readonly rows: readonly TimeOutRow[];
  readonly head: TimeOutRow;
}

export interface TimeOutResult {
  readonly rows: readonly TimeOutRow[];
  readonly groups: readonly TimeOutGroupResult[];
  /** Groups ending within urgentDays, soonest first. */
  readonly urgent: readonly TimeOutGroupResult[];
  /** Groups whose projected margin is below minMargin and not yet ended, lowest first. */
  readonly marginIssues: readonly TimeOutGroupResult[];
  readonly warnings: readonly string[];
  readonly today: number;
}

const EMPTY_TARGET: TimeOutTarget = { start: null, end: null, clicks: null };

/** Campaign Health (column S). */
export function campaignHealth(
  start: number | null,
  end: number | null,
  targeted: number | null,
  achieved: number,
  today: number,
  config: Pick<TimeOutConfig, 'paceAhead' | 'paceOnTrack' | 'paceBehind'>,
): string {
  if (targeted == null || start == null || end == null) return '';
  if (achieved >= targeted) return '🟢 Completed';
  if (today < start) return 'Not Started';
  if (today > end) return 'Ended';
  if (targeted === 0) return '';
  const delivered = achieved / targeted;
  const expected = (today - start + 1) / (end - start + 1);
  const perDay = sheetRound((targeted - achieved) / Math.max(1, end - today), 0);
  if (delivered >= expected + config.paceAhead) return `🟢 Ahead | ${perDay}/day`;
  if (delivered >= expected - config.paceOnTrack) return `🟢 On Pace | ${perDay}/day`;
  if (delivered >= expected - config.paceBehind) return `🟡 Behind | ${perDay}/day`;
  return `🔴 Critical | ${perDay}/day`;
}

/** Remaining days (column T): MAX(0, ROUNDUP(end − TODAY())). */
export function daysLeft(end: number | null, today: number): number | null {
  if (end == null) return null;
  return Math.max(0, sheetRoundUp(end - today, 0));
}

/**
 * Margin on clicks already delivered: (clicks × CPC − media − FS fee − Nova fee on Nova impressions) ÷ (clicks × CPC).
 * Blank when there are no clicks yet.
 */
export function ioMargin(clicks: number, mediaCost: number, novaImpressions: number, config: Pick<TimeOutConfig, 'clientCpc' | 'fsRate' | 'novaCpm'>): number | null {
  const revenue = clicks * config.clientCpc;
  if (revenue <= 0) return null;
  return (revenue - mediaCost * (1 + config.fsRate) - (novaImpressions / 1000) * config.novaCpm) / revenue;
}

type Draft = Omit<TimeOutRow, 'netProfit' | 'margin' | 'projectedNetProfit' | 'projectedMargin' | 'ioMargin' | 'overallMargin'>;

export function calculateTimeOut(input: TimeOutInput, config: TimeOutConfig): TimeOutResult {
  const { today } = input;
  const warnings: string[] = [];
  const out: TimeOutGroupResult[] = [];

  for (const g of groupTimeOutCampaigns(input.rows)) {
    const parent = input.targets.get(g.key) ?? EMPTY_TARGET;
    if (g.hasMain && parent.clicks == null) {
      warnings.push(`No Clicks/View Target in the Campaign Tracker for "${g.members[0]?.item.name ?? g.key}".`);
    }

    // One target per campaign: Targeted sits on the main IO only. Every IO's clicks count towards it,
    // and what is still needed (Total, without the buffer, minus every IO's delivery) is shown once, on the last IO (Oct 2026).
    const groupTargeted = g.hasMain && parent.clicks != null ? sheetRound(parent.clicks + parent.clicks * config.clickBuffer, 0) : null;
    const groupAchieved = sumBlanks(g.members.map((m) => m.item.clicks));
    const groupTotal = g.hasMain ? parent.clicks : null;
    const groupRequired = groupTotal == null ? null : Math.max(groupTotal - groupAchieved, 0);

    const drafts: Draft[] = [];
    let earlierClicks = 0; // clicks of the IOs above this one in the campaign
    g.members.forEach((m, i) => {
      const isChild = m.order > 1;
      const own = input.targets.get(normalizeKey(m.item.name)) ?? EMPTY_TARGET;
      // A 2nd/3rd IO starts on the main campaign's start date and ends with it, unless the tracker has its own end date.
      const start = parent.start;
      const end = isChild ? (own.end ?? parent.end) : parent.end;
      // A 2nd/3rd IO shows what is left for it: main Total − every earlier IO's clicks (Oct 2026). Its Targeted adds the buffer.
      const D = !isChild ? parent.clicks : groupTotal == null || i === 0 ? null : Math.max(groupTotal - earlierClicks, 0);
      earlierClicks += m.item.clicks;
      const isLatest = i === g.members.length - 1;

      const F = m.item.clicks;
      const I = m.item.impressions;
      const L = m.item.cost;

      const E = isChild ? (D == null ? null : sheetRound(D + D * config.clickBuffer, 0)) : groupTargeted;
      const G = isLatest ? groupRequired : null;
      const H = I === 0 ? null : F / I;
      const J = G == null || H == null || H === 0 ? null : sheetRound(G / H, 0);
      const K = J == null ? null : I + J;
      // Money: the clicks still to come are costed once, on the latest IO; earlier IOs count what they have spent.
      // Nova fee on Nova impressions only (impressions × Nova %; Time Out defaults to 0%, Nov 2026).
      const share = config.novaShare;
      const novaImpr = I * share;
      const N = isLatest ? (K == null ? null : ((K * share) / 1000) * config.novaCpm) : (novaImpr / 1000) * config.novaCpm;

      drafts.push({
        name: m.item.name,
        campaignType: TIMEOUT_CAMPAIGN_TYPE,
        groupKey: g.key,
        isChild,
        isHead: i === 0,
        isLatest,
        start,
        end,
        totalClicks: D,
        targetedClicks: E,
        achievedClicks: F,
        requiredClicks: G,
        ctr: H,
        impressions: I,
        novaImpressions: novaImpr,
        nonNovaImpressions: I - novaImpr,
        novaShare: i === 0 ? share : null,
        impressionsNeeded: J,
        impressionsTotal: K,
        mediaCost: L,
        fsFee: L * config.fsRate,
        novaFee: N,
        budget: isChild || D == null ? null : D * config.clientCpc,
        // Health on every IO: the whole campaign's pace (all IOs' clicks against Total Clicks).
        health: campaignHealth(start, end, groupTotal, groupAchieved, today, config),
        daysLeft: daysLeft(end, today),
        comment: isChild && !g.hasMain && i === 0 ? 'Main campaign not in CSV – target not calculated' : '',
        projectedMediaCost: isLatest ? (I > 0 && K != null ? (L / I) * K : L) : L,
      });
    });

    // Group totals live on the head row (one budget per main + 2nd/3rd).
    const sumL = sumBlanks(drafts.map((r) => r.mediaCost));
    const sumM = sumBlanks(drafts.map((r) => r.fsFee));
    const sumN = sumBlanks(drafts.map((r) => r.novaFee));
    const sumU = sumBlanks(drafts.map((r) => r.projectedMediaCost));

    const overall = ioMargin(
      sumBlanks(drafts.map((r) => r.achievedClicks)),
      sumL,
      sumBlanks(drafts.map((r) => r.novaImpressions)),
      config,
    );
    const rows: TimeOutRow[] = drafts.map((r) => {
      const O = r.budget;
      const hasBudget = r.isHead && O != null && O !== 0;
      const P = hasBudget ? O - sumL - sumM - sumN : null;
      const V = hasBudget ? O - sumU * (1 + config.fsRate) - sumN : null;
      return {
        ...r,
        netProfit: P,
        margin: P == null || O == null ? null : P / O,
        projectedNetProfit: V,
        projectedMargin: V == null || O == null ? null : V / O,
        ioMargin: ioMargin(r.achievedClicks, r.mediaCost, r.novaImpressions, config),
        overallMargin: r.isHead ? overall : null,
      };
    });
    const head = rows[0];
    if (head) out.push({ key: g.key, rows, head });
  }

  const urgent = out
    .filter((g) => {
      if (g.head.end == null) return false;
      const days = Math.floor(g.head.end) - today;
      return days >= 0 && days <= config.urgentDays;
    })
    .sort((a, b) => (a.head.end ?? 0) - (b.head.end ?? 0));

  const marginIssues = out
    .filter((g) => {
      const m = g.head.projectedMargin;
      if (m == null || m >= config.minMargin) return false;
      return !(g.head.end != null && Math.floor(g.head.end) < today);
    })
    .sort((a, b) => (a.head.projectedMargin ?? 0) - (b.head.projectedMargin ?? 0));

  return { rows: out.flatMap((g) => g.rows), groups: out, urgent, marginIssues, warnings, today };
}
