export type ThemeName = 'dark' | 'light';

export type AppTheme = {
  name: ThemeName;
  statusBar: 'light' | 'dark';
  background: string;
  backgroundTop: string;
  backgroundBottom: string;
  workspace: string;
  panel: string;
  panelRaised: string;
  panelInset: string;
  border: string;
  borderSoft: string;
  text: string;
  textMuted: string;
  textDim: string;
  gold: string;
  goldSoft: string;
  goldPressed: string;
  activeMeta: string;
  teal: string;
  danger: string;
  toolTones: {
    coral: string;
    ink: string;
    sand: string;
    teal: string;
  };
  canvas: {
    frameBackground: string;
    frameBorder: string;
    checkerBase: string;
    checkerAlt: string;
    gridLine: string;
  };
};

export const THEMES: Record<ThemeName, AppTheme> = {
  dark: {
    name: 'dark',
    statusBar: 'light',
    background: '#262931',
    backgroundTop: '#333844',
    backgroundBottom: '#1b1e24',
    workspace: '#373c47',
    panel: '#454b57',
    panelRaised: '#535a68',
    panelInset: '#2c3039',
    border: '#111318',
    borderSoft: '#686f80',
    text: '#f3f4f6',
    textMuted: '#c5c9d2',
    textDim: '#8d94a4',
    gold: '#d3a15f',
    goldSoft: '#f1dbb4',
    goldPressed: '#ba8645',
    activeMeta: '#5a3e18',
    teal: '#6e8d98',
    danger: '#976464',
    toolTones: {
      coral: '#cb8a75',
      ink: '#d3a15f',
      sand: '#9a9284',
      teal: '#72939d',
    },
    canvas: {
      frameBackground: '#d3cbbb',
      frameBorder: '#111318',
      checkerBase: '#fbf5ea',
      checkerAlt: '#ebdfc7',
      gridLine: 'rgba(17,19,24,0.2)',
    },
  },
  light: {
    name: 'light',
    statusBar: 'dark',
    background: '#e4e0d8',
    backgroundTop: '#f3eee5',
    backgroundBottom: '#d0c8bc',
    workspace: '#d7d0c4',
    panel: '#ece6dc',
    panelRaised: '#fbf7ef',
    panelInset: '#c6bdae',
    border: '#4b443c',
    borderSoft: '#8b8174',
    text: '#171411',
    textMuted: '#544c44',
    textDim: '#81776b',
    gold: '#c68b40',
    goldSoft: '#f2dcb4',
    goldPressed: '#b4772e',
    activeMeta: '#664922',
    teal: '#6f8a84',
    danger: '#af7165',
    toolTones: {
      coral: '#d89079',
      ink: '#d3a15b',
      sand: '#aaa08d',
      teal: '#7c9a93',
    },
    canvas: {
      frameBackground: '#efe7da',
      frameBorder: '#4b443c',
      checkerBase: '#fbf7ef',
      checkerAlt: '#e9dfc8',
      gridLine: 'rgba(76,68,60,0.18)',
    },
  },
};
