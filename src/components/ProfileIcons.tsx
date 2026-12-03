import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * Custom outline padlock icon matching the user's exact reference design:
 * crisp thick outline shackle, rectangular body with subtle curved base, and centered vertical keyhole bar.
 */
export const ProfileLockIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Rounded shackle */}
    <path
      d="M7.5 10.5V7.6C7.5 5.1 9.5 3.2 12 3.2C14.5 3.2 16.5 5.1 16.5 7.6V10.5"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
    />
    {/* Padlock body */}
    <rect
      x="4.5"
      y="10.2"
      width="15"
      height="10.8"
      rx="2.2"
      stroke="currentColor"
      strokeWidth="2.3"
    />
    {/* Vertical keyhole bar */}
    <rect x="11" y="13.6" width="2" height="4.2" rx="0.6" fill="currentColor" />
  </svg>
);

/**
 * Custom outline diagonal edit pencil icon matching the user's exact reference design:
 * crisp thick white outline, eraser band, center line, and pointed nib pointing bottom-left.
 */
export const ProfilePencilIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M15.8 4.4L19.6 8.2L9.2 18.6L4.6 19.6L5.6 15L15.8 4.4Z"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M13.5 6.7L17.3 10.5"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path
      d="M8.5 15.5L15.1 8.9"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
    />
  </svg>
);

interface ProfileToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  ariaLabel?: string;
}

/**
 * iOS-style pill toggle switch matching the user's exact reference images:
 * vibrant blue (#007aff) when ON, neutral grey (#8e8e93) when OFF, large white circular thumb.
 */
export const ProfileToggleSwitch: React.FC<ProfileToggleSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  ariaLabel
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onChange}
    className={`relative inline-flex h-[30px] w-[52px] shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 ease-in-out focus:outline-none disabled:opacity-55 ${
      checked ? 'bg-[#007aff]' : 'bg-[#8e8e93]'
    }`}
  >
    <span
      aria-hidden="true"
      className={`pointer-events-none inline-block h-[24px] w-[24px] transform rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)] transition-transform duration-200 ease-in-out ${
        checked ? 'translate-x-[22px]' : 'translate-x-0'
      }`}
    />
  </button>
);
