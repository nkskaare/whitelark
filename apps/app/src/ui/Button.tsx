// The app's buttons, one component for all of them (UI principle 1: one look, set by the theme).
//
// Button: an icon (or a short word), a label that is its tooltip and its name for screen readers, and an action.
// `on` fills it (inverted colours): a toggle that is on, or the open tab. Size comes from CSS (`--btn`): 34 px on a
// computer, `small` 28 px, and the finger size `--tap` on a phone for both.
//
// ButtonGroup: buttons joined in one frame, across or stacked. The buttons keep their own frame and overlap by one
// line, so a group is exactly as wide (stacked) or tall (across) as a single button and lines up with them.
// Segmented (one choice of several) is a ButtonGroup with a sliding highlight.
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode, Ref } from 'react';
import type { IconType } from 'react-icons';

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  /** The icon. Leave out to show `children` (a word such as "3D"). */
  icon?: IconType;
  /** Tooltip and accessible name. */
  label: string;
  /** Filled: on, open, picked. Sets aria-pressed unless a role says otherwise. */
  on?: boolean;
  small?: boolean;
  /** A dot in the corner: something new behind it. */
  dot?: boolean;
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
};

export function Button({ icon: Icon, label, on, small, dot, className = '', children, role, ...rest }: ButtonProps) {
  return (
    <button type="button" title={label} aria-label={label} role={role}
      aria-pressed={on === undefined || role ? undefined : on}
      className={`ib ${small ? 'small' : ''} ${on ? 'on' : ''} ${dot ? 'has-dot' : ''} ${className}`} {...rest}>
      {Icon ? <Icon /> : null}
      {children}
    </button>
  );
}

export function ButtonGroup({ vertical, label, role = 'group', className = '', children, ...rest }: {
  vertical?: boolean;
  /** For screen readers: what the buttons are for. */
  label: string;
  role?: string;
  className?: string;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
} & Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'className' | 'children'>) {
  return (
    <div role={role} aria-label={label} className={`btn-group ${vertical ? 'vertical' : ''} ${className}`} {...rest}>
      {children}
    </div>
  );
}
