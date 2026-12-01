import { useEffect, useId, useRef, useState } from "react";
import styles from "./dashboard.module.css";

const InfoTooltip = ({ label, text }) => {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const wrapperRef = useRef(null);
  const buttonRef = useRef(null);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return undefined;

    const closeOnOutsidePointer = (event) => {
      if (!wrapperRef.current?.contains(event.target)) {
        setOpen(false);
        setPinned(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        setPinned(false);
      }
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <span
      className={styles.infoTooltipWrap}
      ref={wrapperRef}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse" && !pinned) setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (
          event.pointerType === "mouse" &&
          !pinned &&
          document.activeElement !== buttonRef.current
        ) {
          setOpen(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.infoButton}
        aria-label={`More information about ${label}`}
        aria-describedby={tooltipId}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.contains(event.relatedTarget)) {
            setOpen(false);
            setPinned(false);
          }
        }}
        onClick={() => {
          setPinned((previous) => {
            const next = !previous;
            setOpen(next);
            return next;
          });
        }}
      >
        i
      </button>
      {open ? (
        <span id={tooltipId} className={styles.infoTooltip} role="tooltip">
          {text}
        </span>
      ) : (
        <span id={tooltipId} className={styles.visuallyHidden}>
          {text}
        </span>
      )}
    </span>
  );
};

export default InfoTooltip;
