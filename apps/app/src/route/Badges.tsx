// Hearts by a shared route or a person's tag (docs/PLAN-sharing.md).
import { TbHeartFilled } from 'react-icons/tb';
import './Badges.css';

const heartsOf = (n: number) => `${n} ${n === 1 ? 'heart' : 'hearts'}`;

/** Hearts from others, where there are any. */
export const Hearts = ({ n }: { n?: number }) =>
  n ? (
    <span className="hearts" title={heartsOf(n)}>
      <TbHeartFilled size={12} /> {n}
    </span>
  ) : null;
