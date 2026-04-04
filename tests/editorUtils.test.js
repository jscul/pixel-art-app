import { describe, expect, test } from 'bun:test';

import {
  collectPreviewFillCells,
  fillSelectionPixelsByColor,
  countSelectionCells,
  createSelectionFromColor,
  createSelectionFromPolygon,
  filterPixelPerfectPath,
  moveSelectionPixels,
  parseProjectDocument,
  renameFrames,
} from '../src/lib/editorUtils.ts';
import { createPixelFrame, createPixelGrid, createPixelLayer } from '../src/lib/pixelArt.ts';

describe('editorUtils', () => {
  test('moveSelectionPixels moves pixels and clears the original area', () => {
    const size = 4;
    const pixels = createPixelGrid(size);
    pixels[5] = '#111111';
    pixels[6] = '#222222';

    const result = moveSelectionPixels(
      pixels,
      size,
      { x: 1, y: 1, width: 2, height: 1 },
      1,
      1,
    );

    expect(result.bounds).toEqual({ x: 2, y: 2, width: 2, height: 1 });
    expect(result.pixels[5]).toBeNull();
    expect(result.pixels[6]).toBeNull();
    expect(result.pixels[10]).toBe('#111111');
    expect(result.pixels[11]).toBe('#222222');
  });

  test('moveSelectionPixels preserves masked selections', () => {
    const size = 4;
    const pixels = createPixelGrid(size);
    pixels[5] = '#111111';
    pixels[6] = '#222222';

    const result = moveSelectionPixels(
      pixels,
      size,
      { x: 1, y: 1, width: 2, height: 1, mask: [true, false] },
      1,
      1,
    );

    expect(result.bounds).toEqual({ x: 2, y: 2, width: 2, height: 1, mask: [true, false] });
    expect(result.pixels[5]).toBeNull();
    expect(result.pixels[6]).toBe('#222222');
    expect(result.pixels[10]).toBe('#111111');
    expect(result.pixels[11]).toBeNull();
  });

  test('filterPixelPerfectPath removes redundant corner pixels', () => {
    const filtered = filterPixelPerfectPath([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ]);

    expect(filtered).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
    ]);
  });

  test('createSelectionFromColor builds a masked selection for matching pixels', () => {
    const pixels = [
      '#111111', null, '#111111',
      null, '#111111', null,
      null, null, null,
    ];

    const selection = createSelectionFromColor(pixels, 3, '#111111');

    expect(selection).toEqual({
      x: 0,
      y: 0,
      width: 3,
      height: 2,
      mask: [true, false, true, false, true, false],
    });
  });

  test('createSelectionFromPolygon fills a simple lasso region', () => {
    const selection = createSelectionFromPolygon([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
      { x: 1, y: 2 },
    ]);

    expect(selection).toEqual({ x: 1, y: 1, width: 2, height: 2 });
    expect(countSelectionCells(selection)).toBe(4);
  });

  test('fillSelectionPixelsByColor fills matching colors within the active selection', () => {
    const pixels = [
      '#111111', '#222222', '#111111',
      '#111111', '#222222', '#111111',
      '#333333', '#222222', '#111111',
    ];

    const changed = fillSelectionPixelsByColor(
      pixels,
      '#ff0000',
      3,
      {
        x: 0,
        y: 0,
        width: 3,
        height: 3,
        mask: [
          true, false, true,
          true, false, true,
          false, false, false,
        ],
      },
      { x: 0, y: 0 },
    );

    expect(changed).toBe(true);
    expect(pixels).toEqual([
      '#ff0000', '#222222', '#ff0000',
      '#ff0000', '#222222', '#ff0000',
      '#333333', '#222222', '#111111',
    ]);
  });

  test('collectPreviewFillCells matches selection-scoped bucket behavior', () => {
    const pixels = [
      '#111111', '#222222', '#111111',
      '#111111', '#222222', '#111111',
      '#333333', '#222222', '#111111',
    ];

    const previewCells = collectPreviewFillCells(
      pixels,
      '#ff0000',
      3,
      { x: 0, y: 0 },
      'contiguous',
      {
        x: 0,
        y: 0,
        width: 3,
        height: 3,
        mask: [
          true, false, true,
          true, false, true,
          false, false, false,
        ],
      },
    );

    expect(previewCells).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 1 },
      { x: 2, y: 1 },
    ]);
  });

  test('collectPreviewFillCells returns only changed pixels for global fill', () => {
    const previewCells = collectPreviewFillCells(
      [
        '#111111', '#ff0000',
        null, '#222222',
      ],
      '#ff0000',
      2,
      { x: 0, y: 0 },
      'global',
      null,
    );

    expect(previewCells).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ]);
  });

  test('parseProjectDocument sanitizes malformed project files', () => {
    const parsed = parseProjectDocument(
      JSON.stringify({
        version: 1,
        savedAt: '2026-04-02T12:00:00.000Z',
        activeFrameId: 'missing-frame',
        activeLayerId: 'missing-layer',
        gridSize: 4.4,
        frames: [
          {
            id: '',
            name: '',
            durationUnits: 0,
            layers: [
              {
                id: '',
                name: '',
                locked: 'yes',
                opacity: 220,
                visible: 'yes',
                pixels: ['#111111', '#222222', 'bad', null],
              },
            ],
          },
        ],
        settings: {
          brushSize: 99,
          brushSoftness: 140,
          eraserSize: -2,
          fillMode: 'global',
          fps: 40,
          mirrorX: true,
          onionSkin: true,
          onionSkinIntensity: 7,
          playbackRangeMode: 'marked',
          playbackRangeStartFrameId: 'missing',
          playbackRangeEndFrameId: 'missing',
          pixelPerfect: true,
          softBrush: true,
          showCheckerboard: false,
          showGrid: false,
          themeName: 'neon',
          tool: 'laser',
          rotation: 540,
          zoom: 5,
        },
      }),
    );

    expect(parsed.gridSize).toBe(4);
    expect(parsed.frames).toHaveLength(1);
    expect(parsed.frames[0].id).toBe('frame-1');
    expect(parsed.frames[0].name).toBe('Frame 1');
    expect(parsed.frames[0].durationUnits).toBe(1);
    expect(parsed.frames[0].layers[0].id).toBe('layer-1-1');
    expect(parsed.frames[0].layers[0].name).toBe('Layer 1');
    expect(parsed.frames[0].layers[0].locked).toBe(false);
    expect(parsed.frames[0].layers[0].opacity).toBe(100);
    expect(parsed.frames[0].layers[0].pixels).toHaveLength(16);
    expect(parsed.activeFrameId).toBe(parsed.frames[0].id);
    expect(parsed.activeLayerId).toBe(parsed.frames[0].layers[0].id);
    expect(parsed.settings.brushSize).toBe(3);
    expect(parsed.settings.brushSoftness).toBe(100);
    expect(parsed.settings.eraserSize).toBe(1);
    expect(parsed.settings.fps).toBe(24);
    expect(parsed.settings.onionSkinIntensity).toBe(3);
    expect(parsed.settings.playbackRangeMode).toBe('marked');
    expect(parsed.settings.playbackRangeStartFrameId).toBe(parsed.frames[0].id);
    expect(parsed.settings.playbackRangeEndFrameId).toBe(parsed.frames[0].id);
    expect(parsed.settings.showCheckerboard).toBe(false);
    expect(parsed.settings.softBrush).toBe(true);
    expect(parsed.settings.themeName).toBe('dark');
    expect(parsed.settings.tool).toBe('brush');
    expect(parsed.settings.rotation).toBe(-180);
    expect(parsed.settings.zoom).toBe(3);
  });

  test('parseProjectDocument defaults checkerboard to true for legacy files', () => {
    const parsed = parseProjectDocument(
      JSON.stringify({
        version: 1,
        savedAt: '2026-04-02T12:00:00.000Z',
        activeFrameId: 'frame-1',
        activeLayerId: 'layer-1-1',
        gridSize: 4,
        frames: [createPixelFrame('frame-1', 'Frame 1', [createPixelLayer('layer-1-1', 'Layer 1', 4)])],
        settings: {
          showGrid: true,
          tool: 'brush',
          themeName: 'dark',
          zoom: 1,
        },
      }),
    );

    expect(parsed.settings.showCheckerboard).toBe(true);
    expect(parsed.settings.softBrush).toBe(false);
    expect(parsed.settings.brushSoftness).toBe(50);
    expect(parsed.settings.rotation).toBe(0);
  });

  test('renameFrames preserves frame timing metadata', () => {
    const frame = createPixelFrame(
      'frame-a',
      'Custom',
      [createPixelLayer('layer-a', 'Layer 1', 4)],
      { durationUnits: 3 },
    );

    const renamed = renameFrames([frame]);

    expect(renamed[0].name).toBe('Frame 1');
    expect(renamed[0].durationUnits).toBe(3);
  });
});
