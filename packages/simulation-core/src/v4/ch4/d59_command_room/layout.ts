/** Responsive layout contract (320px mobile & 1280px desktop),
 * tap target hit-testing, scroll-bound clamping, and keyboard shortcuts.
 */
import type {
  ActivePanel,
  KeyboardShortcutAction,
  LayoutBreakpoint,
  LayoutContract,
  LayoutRegionId,
  RectPx,
  ScrollBoundsState,
  TapTargetContract,
} from './types.js';

export const MIN_TAP_TARGET_PX = 44;
export const MOBILE_320_WIDTH = 320;
export const MOBILE_320_HEIGHT = 640;
export const DESKTOP_1280_WIDTH = 1280;
export const DESKTOP_1280_HEIGHT = 720;

export function classifyBreakpoint(viewportWidthPx: number): LayoutBreakpoint {
  return viewportWidthPx < 768 ? 'mobile-320' : 'desktop-1280';
}

export function clampScrollBounds(
  regionId: LayoutRegionId,
  scrollTop: number,
  contentHeightPx: number,
  containerHeightPx: number,
): ScrollBoundsState {
  const safeContent = Math.max(0, contentHeightPx);
  const safeContainer = Math.max(0, containerHeightPx);
  const maxScrollTop = Math.max(0, safeContent - safeContainer);
  const finiteTop = Number.isFinite(scrollTop) ? scrollTop : 0;
  const clampedTop = Math.max(0, Math.min(maxScrollTop, finiteTop));
  return {
    regionId,
    scrollTop: clampedTop,
    maxScrollTop,
    contentHeightPx: safeContent,
    containerHeightPx: safeContainer,
    overflowY: maxScrollTop > 0,
    atTop: clampedTop <= 0,
    atBottom: clampedTop >= maxScrollTop,
    clamped: clampedTop !== finiteTop,
  };
}

export interface LayoutContentHeights {
  readonly messages?: number;
  readonly objectives?: number;
  readonly decision?: number;
  readonly aar?: number;
  readonly editor?: number;
}

export function computeLayoutContract(
  viewportWidthPx: number,
  viewportHeightPx: number,
  activePanel: ActivePanel,
  scrollPositions: Partial<Record<LayoutRegionId, number>> = {},
  contentHeights: LayoutContentHeights = {},
): LayoutContract {
  const vw = Math.max(MOBILE_320_WIDTH, Math.round(viewportWidthPx));
  const vh = Math.max(480, Math.round(viewportHeightPx));
  const breakpoint = classifyBreakpoint(vw);
  const isMobile = breakpoint === 'mobile-320';
  const safeAreaBottomPx = isMobile ? 16 : 0;

  let regions: Record<LayoutRegionId, RectPx>;
  let tapTargets: TapTargetContract[];

  if (isMobile) {
    const headerH = 56;
    const actionBarH = 56;
    const usableH = Math.max(180, vh - headerH - actionBarH - safeAreaBottomPx);
    const mapH = activePanel === 'map' ? usableH : Math.max(120, Math.floor(usableH * 0.42));
    const drawerY = headerH + mapH;
    const drawerH = Math.max(0, usableH - mapH);
    const drawerRect: RectPx = { x: 0, y: drawerY, width: vw, height: drawerH };

    regions = {
      'header-objectives': { x: 0, y: 0, width: vw, height: headerH },
      'map-canvas': { x: 0, y: headerH, width: vw, height: mapH },
      'action-bar': { x: 0, y: vh - actionBarH - safeAreaBottomPx, width: vw, height: actionBarH },
      'messages-drawer': drawerRect,
      'decision-panel': drawerRect,
      'aar-panel': drawerRect,
      'editor-panel': drawerRect,
      'tutorial-overlay': { x: 8, y: headerH + 8, width: vw - 16, height: 112 },
    };

    // 6 buttons in a 320px bottom bar must each be >= 44px wide (6 * 44 = 264 <= 320).
    const btnCount = 6;
    const gap = 4;
    const btnW = Math.floor((vw - gap * (btnCount + 1)) / btnCount);
    const barY = regions['action-bar'].y + 4;
    const btnH = MIN_TAP_TARGET_PX + 4;
    const defs: Array<{ id: string; label: string }> = [
      { id: 'one-tap-start', label: 'Start' },
      { id: 'toggle-slow', label: 'Slow' },
      { id: 'next-decision', label: 'Next' },
      { id: 'toggle-messages', label: 'Log' },
      { id: 'toggle-spectator', label: 'Spec' },
      { id: 'toggle-aar', label: 'AAR' },
    ];
    tapTargets = defs.map((d, i) => ({
      controlId: d.id,
      label: d.label,
      regionId: 'action-bar',
      rect: { x: gap + i * (btnW + gap), y: barY, width: btnW, height: btnH },
      minTouchPx: MIN_TAP_TARGET_PX,
    }));

    // Header objectives chip target
    tapTargets.push({
      controlId: 'toggle-objectives',
      label: 'Objectives',
      regionId: 'header-objectives',
      rect: { x: 4, y: 4, width: 108, height: 48 },
      minTouchPx: MIN_TAP_TARGET_PX,
    });
    tapTargets.push({
      controlId: 'toggle-editor',
      label: 'Editor',
      regionId: 'header-objectives',
      rect: { x: vw - 112, y: 4, width: 52, height: 48 },
      minTouchPx: MIN_TAP_TARGET_PX,
    });
    tapTargets.push({
      controlId: 'toggle-tutorial',
      label: 'Guide',
      regionId: 'header-objectives',
      rect: { x: vw - 56, y: 4, width: 52, height: 48 },
      minTouchPx: MIN_TAP_TARGET_PX,
    });
  } else {
    const headerH = 56;
    const actionBarH = 60;
    const leftRailW = Math.min(320, Math.round(vw * 0.24));
    const rightDockW = Math.min(340, Math.round(vw * 0.26));
    const centerW = Math.max(320, vw - leftRailW - rightDockW);
    const bodyH = Math.max(240, vh - headerH - actionBarH);
    const leftHalfH = Math.floor(bodyH * 0.45);
    const msgH = bodyH - leftHalfH;

    regions = {
      'header-objectives': { x: 0, y: headerH, width: leftRailW, height: leftHalfH },
      'messages-drawer': { x: 0, y: headerH + leftHalfH, width: leftRailW, height: msgH },
      'map-canvas': { x: leftRailW, y: headerH, width: centerW, height: bodyH },
      'decision-panel': { x: leftRailW + centerW, y: headerH, width: rightDockW, height: Math.floor(bodyH * 0.52) },
      'aar-panel': {
        x: leftRailW + centerW,
        y: headerH + Math.floor(bodyH * 0.52),
        width: rightDockW,
        height: bodyH - Math.floor(bodyH * 0.52),
      },
      'editor-panel': { x: leftRailW + centerW, y: headerH, width: rightDockW, height: bodyH },
      'action-bar': { x: 0, y: vh - actionBarH, width: vw, height: actionBarH },
      'tutorial-overlay': { x: leftRailW + 16, y: headerH + 16, width: 320, height: 116 },
    };

    const defs: Array<{ id: string; label: string }> = [
      { id: 'one-tap-start', label: 'Start Battle' },
      { id: 'toggle-pause', label: 'Pause / Resume' },
      { id: 'toggle-slow', label: 'Slow Motion' },
      { id: 'next-decision', label: 'Next Decision' },
      { id: 'toggle-objectives', label: 'Objectives' },
      { id: 'toggle-messages', label: 'Messages' },
      { id: 'toggle-spectator', label: 'Spectator View' },
      { id: 'toggle-aar', label: 'After-Action' },
      { id: 'toggle-editor', label: 'Battle Editor' },
      { id: 'toggle-tutorial', label: 'Tutorial' },
    ];
    const gap = 8;
    const btnW = Math.max(96, Math.floor((vw - gap * (defs.length + 1)) / defs.length));
    const barY = regions['action-bar'].y + 8;
    tapTargets = defs.map((d, i) => ({
      controlId: d.id,
      label: d.label,
      regionId: 'action-bar',
      rect: { x: gap + i * (btnW + gap), y: barY, width: btnW, height: 44 },
      minTouchPx: MIN_TAP_TARGET_PX,
    }));
  }

  let maxRight = vw;
  for (const r of Object.values(regions)) {
    if (r.x + r.width > maxRight) maxRight = r.x + r.width;
  }
  for (const t of tapTargets) {
    if (t.rect.x + t.rect.width > maxRight) maxRight = t.rect.x + t.rect.width;
  }

  const scrollStates: Record<LayoutRegionId, ScrollBoundsState> = {
    'header-objectives': clampScrollBounds(
      'header-objectives',
      scrollPositions['header-objectives'] ?? 0,
      contentHeights.objectives ?? regions['header-objectives'].height,
      regions['header-objectives'].height,
    ),
    'map-canvas': clampScrollBounds('map-canvas', 0, regions['map-canvas'].height, regions['map-canvas'].height),
    'action-bar': clampScrollBounds('action-bar', 0, regions['action-bar'].height, regions['action-bar'].height),
    'messages-drawer': clampScrollBounds(
      'messages-drawer',
      scrollPositions['messages-drawer'] ?? 0,
      contentHeights.messages ?? 240,
      regions['messages-drawer'].height,
    ),
    'decision-panel': clampScrollBounds(
      'decision-panel',
      scrollPositions['decision-panel'] ?? 0,
      contentHeights.decision ?? 180,
      regions['decision-panel'].height,
    ),
    'aar-panel': clampScrollBounds(
      'aar-panel',
      scrollPositions['aar-panel'] ?? 0,
      contentHeights.aar ?? 220,
      regions['aar-panel'].height,
    ),
    'editor-panel': clampScrollBounds(
      'editor-panel',
      scrollPositions['editor-panel'] ?? 0,
      contentHeights.editor ?? 420,
      regions['editor-panel'].height,
    ),
    'tutorial-overlay': clampScrollBounds(
      'tutorial-overlay',
      0,
      regions['tutorial-overlay'].height,
      regions['tutorial-overlay'].height,
    ),
  };

  return {
    breakpoint,
    viewportWidthPx: vw,
    viewportHeightPx: vh,
    minTapTargetPx: MIN_TAP_TARGET_PX,
    horizontalOverflowPx: Math.max(0, maxRight - vw),
    safeAreaBottomPx,
    regions,
    scrollStates,
    tapTargets,
  };
}

export function hitTestTapTarget(
  layout: LayoutContract,
  x: number,
  y: number,
): TapTargetContract | null {
  if (x < 0 || y < 0 || x > layout.viewportWidthPx || y > layout.viewportHeightPx) return null;
  // Prefer explicit control tap targets (checked in reverse so overlays win)
  for (let i = layout.tapTargets.length - 1; i >= 0; i--) {
    const t = layout.tapTargets[i];
    const r = t.rect;
    if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
      return t;
    }
  }
  return null;
}

export function resolveKeyboardShortcut(
  key: string,
  modifiers: { ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean } = {},
): KeyboardShortcutAction {
  if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) {
    return { matched: false, key, action: 'none' };
  }
  const normalized = key.length === 1 ? key.toLowerCase() : key;
  switch (normalized) {
    case 'Enter':
      return { matched: true, key, action: 'one-tap-start' };
    case ' ':
    case 'Space':
      return { matched: true, key, action: 'toggle-pause' };
    case '1':
      return { matched: true, key, action: 'speed-slow' };
    case '2':
      return { matched: true, key, action: 'speed-normal' };
    case '3':
      return { matched: true, key, action: 'speed-fast' };
    case 'n':
      return { matched: true, key, action: 'next-decision' };
    case 'o':
      return { matched: true, key, action: 'toggle-objectives' };
    case 'm':
      return { matched: true, key, action: 'toggle-messages' };
    case 's':
      return { matched: true, key, action: 'toggle-spectator' };
    case 'r':
      return { matched: true, key, action: 'toggle-aar' };
    case 'e':
      return { matched: true, key, action: 'toggle-editor' };
    case 't':
      return { matched: true, key, action: 'toggle-tutorial' };
    case 'Escape':
      return { matched: true, key, action: 'cancel-escape' };
    default:
      return { matched: false, key, action: 'none' };
  }
}
