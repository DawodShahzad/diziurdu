import React, { useState, useRef, useEffect, useCallback } from 'react';

interface UseSheetDragDismissOptions {
  isOpen: boolean;
  onDismiss: () => void;
  disabled?: boolean;
  minThresholdPx?: number;
  heightRatioThreshold?: number;
}

export function useSheetDragDismiss({
  isOpen,
  onDismiss,
  disabled = false,
  minThresholdPx = 68,
  heightRatioThreshold = 0.25
}: UseSheetDragDismissOptions) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const latestDragYRef = useRef<number>(0);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDragY(0);
    setIsDragging(false);
    startYRef.current = null;
    latestDragYRef.current = 0;
  }, [isOpen]);

  const finishDrag = useCallback(
    (deltaY: number) => {
      const sheetHeight = sheetRef.current?.offsetHeight || 320;
      const threshold = Math.max(minThresholdPx, sheetHeight * heightRatioThreshold);
      if (deltaY >= threshold && !disabled) {
        setDragY(0);
        setIsDragging(false);
        startYRef.current = null;
        latestDragYRef.current = 0;
        onDismiss();
      } else {
        setDragY(0);
        setIsDragging(false);
        startYRef.current = null;
        latestDragYRef.current = 0;
      }
    },
    [disabled, heightRatioThreshold, minThresholdPx, onDismiss]
  );

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (disabled || e.touches.length !== 1) return;
      startYRef.current = e.touches[0].clientY;
      latestDragYRef.current = 0;
      setIsDragging(true);
    },
    [disabled]
  );

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    if (startYRef.current === null || e.touches.length === 0) return;
    const deltaY = Math.max(0, e.touches[0].clientY - startYRef.current);
    latestDragYRef.current = deltaY;
    setDragY(deltaY);
  }, []);

  const onTouchEnd = useCallback(() => {
    if (startYRef.current === null) return;
    finishDrag(latestDragYRef.current);
  }, [finishDrag]);

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      startYRef.current = e.clientY;
      latestDragYRef.current = 0;
      setIsDragging(true);

      const handleMouseMove = (moveEvent: MouseEvent) => {
        if (startYRef.current === null) return;
        const deltaY = Math.max(0, moveEvent.clientY - startYRef.current);
        latestDragYRef.current = deltaY;
        setDragY(deltaY);
      };

      const handleMouseUp = (upEvent: MouseEvent) => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('mouseup', handleMouseUp);
        if (startYRef.current === null) return;
        const deltaY = Math.max(0, upEvent.clientY - startYRef.current);
        finishDrag(deltaY);
      };

      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [disabled, finishDrag]
  );

  const handleDragBind = {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel: onTouchEnd,
    onMouseDown
  };

  const sheetDragStyle: React.CSSProperties = {
    transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
    transition: isDragging ? 'none' : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
  };

  return {
    sheetRef,
    dragY,
    isDragging,
    handleDragBind,
    sheetDragStyle
  };
}
