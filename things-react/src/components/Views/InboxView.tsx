import { inboxItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/inbox.hbs` + `../app/controllers/inbox.js`.
export function InboxView() {
  const { data, now } = useThings();
  const items = inboxItems(data, now);
  const filtered = useFilterByTags(items);

  return (
    <AppMain folder="inbox" hasContent={items.length > 0}>
      {selectBetween => <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />}
    </AppMain>
  );
}

export default InboxView;
