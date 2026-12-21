import { logbookGroup, logbookItems } from '../../models/selectors';
import { useFocus } from '../../focus';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import { ItemsList } from '../ItemsList';
import { groupPreserveOrder } from './viewHelpers';

// Ports `../app/templates/logbook.hbs` + `../app/controllers/logbook.js`.
export function LogbookView() {
  const { data } = useThings();
  const { focus } = useFocus();
  const items = logbookItems(data, focus);
  const filtered = useFilterByTags(items);

  const sorted = [...filtered].sort(
    (a, b) => (b.processedAt?.getTime() ?? 0) - (a.processedAt?.getTime() ?? 0)
  );
  const groups = groupPreserveOrder(sorted, logbookGroup);

  return (
    <AppMain folder="logbook" hasContent={items.length > 0}>
      {selectBetween => (
        <>
          {groups.map(([groupName, groupItems]) => (
            <div className="c-folder__group" key={groupName}>
              <div className="c-folder__group-title">
                <div className="c-folder__group-title-inner">
                  <div className="c-folder__group-text">{groupName}</div>
                </div>
              </div>

              <ItemsList items={groupItems} isSortable={false} selectBetween={selectBetween} />
            </div>
          ))}
        </>
      )}
    </AppMain>
  );
}

export default LogbookView;
