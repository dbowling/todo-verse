import { todayItems } from '../../models/selectors';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { sortByOrder } from './viewHelpers';

// Ports `../app/templates/today.hbs` + `../app/controllers/today.js`.
export function TodayView() {
  const { data, now } = useThings();
  const items = todayItems(data, now);
  const filtered = useFilterByTags(items);

  return (
    <AppMain folder="today" hasContent={items.length > 0}>
      {selectBetween => <ItemsList items={sortByOrder(filtered)} selectBetween={selectBetween} />}
    </AppMain>
  );
}

export default TodayView;
