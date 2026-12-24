import { useEffect } from 'react';
import { initMotion } from './motion.js';
import './motion.css';

export default function MotionRoot() {
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    if (w.__staticMode) {
      document.documentElement.classList.remove('motion-ready');
      return;
    }
    w.__motionStarted = true;
    return initMotion();
  }, []);
  return null;
}
