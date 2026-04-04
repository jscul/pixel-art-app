import {
  createElement,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Platform } from 'react-native';

import type { AppTheme } from '../lib/theme';

interface TooltipProps {
  children: ReactNode;
  disabled?: boolean;
  label: string;
  shortcut?: string;
  theme: AppTheme;
}

const SHOW_DELAY_MS = 120;

export function Tooltip({ children, disabled = false, label, shortcut, theme }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) {
        clearTimeout(showTimerRef.current);
      }
    };
  }, []);

  if (Platform.OS !== 'web' || disabled || !label) {
    return <>{children}</>;
  }

  function beginShow() {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current);
    }

    showTimerRef.current = setTimeout(() => {
      showTimerRef.current = null;
      setVisible(true);
    }, SHOW_DELAY_MS);
  }

  function hide() {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }

    setVisible(false);
  }

  const wrapperStyle: CSSProperties = {
    position: 'relative',
    display: 'inline-flex',
    overflow: 'visible',
    verticalAlign: 'top',
  };
  const tooltipWrapStyle: CSSProperties = {
    position: 'absolute',
    left: '50%',
    bottom: 'calc(100% + 8px)',
    transform: 'translateX(-50%)',
    pointerEvents: 'none',
    zIndex: 80,
  };
  const tooltipStyle: CSSProperties = {
    padding: '6px 8px',
    borderRadius: '4px',
    border: `1px solid ${theme.border}`,
    background: theme.panel,
    color: theme.text,
    fontFamily: 'monospace',
    fontSize: '11px',
    fontWeight: 700,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    boxShadow:
      theme.name === 'dark'
        ? '0 6px 20px rgba(0, 0, 0, 0.28)'
        : '0 6px 18px rgba(25, 24, 21, 0.14)',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  };
  const shortcutStyle: CSSProperties = {
    padding: '2px 4px',
    borderRadius: '3px',
    border: `1px solid ${theme.borderSoft}`,
    background: theme.panelInset,
    color: theme.textMuted,
    fontSize: '10px',
    lineHeight: 1,
  };
  const arrowStyle: CSSProperties = {
    width: 8,
    height: 8,
    margin: '-1px auto 0',
    transform: 'rotate(45deg)',
    background: theme.panel,
    borderRight: `1px solid ${theme.border}`,
    borderBottom: `1px solid ${theme.border}`,
  };

  return createElement(
    'div',
    {
      onBlur: hide,
      onFocus: beginShow,
      onMouseEnter: beginShow,
      onMouseLeave: hide,
      style: wrapperStyle,
    },
    children,
    visible
        ? createElement(
          'div',
          { style: tooltipWrapStyle },
          createElement(
            'div',
            { style: tooltipStyle },
            createElement('span', null, label),
            shortcut ? createElement('span', { style: shortcutStyle }, shortcut) : null,
          ),
          createElement('div', { style: arrowStyle }),
        )
      : null,
  );
}
