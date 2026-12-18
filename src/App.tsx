import { useState } from 'react';
import { ToastProvider } from './components/ui/Toast';
import { InventoryPage } from './pages/InventoryPage';
import { ItemDetailsPage } from './pages/ItemDetailsPage';
import { SettingsPage } from './pages/SettingsPage';
import { BatchUpdatePage } from './pages/BatchUpdatePage';
import { ItemFormSheet } from './components/inventory/ItemFormSheet';
import { useItem } from './hooks/useInventory';

type Screen =
  | { name: 'home' }
  | { name: 'item'; itemId: string }
  | { name: 'settings' }
  | { name: 'batch' };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [showAdd, setShowAdd] = useState(false);
  const [editItemId, setEditItemId] = useState<string | null>(null);

  const editItemData = useItem(editItemId);

  function goHome() {
    setScreen({ name: 'home' });
  }
  function openItem(itemId: string) {
    setScreen({ name: 'item', itemId });
  }
  function openSettings() {
    setScreen({ name: 'settings' });
  }

  const screenKey = screen.name === 'item' ? `item-${screen.itemId}` : screen.name;

  return (
    <ToastProvider>
      <div className="min-h-screen overflow-x-hidden bg-[#f6faf9] text-[#1a2e2b]">
        <div key={screenKey} className="animate-fade-in">
          {screen.name === 'home' && (
            <InventoryPage
              onAddItem={() => setShowAdd(true)}
              onOpenItem={openItem}
              onOpenSettings={openSettings}
              onOpenBatch={() => setScreen({ name: 'batch' })}
            />
          )}

          {screen.name === 'item' && (
            <ItemDetailsPage
              itemId={screen.itemId}
              onBack={goHome}
              onEdit={() => setEditItemId(screen.itemId)}
            />
          )}

          {screen.name === 'settings' && (
            <SettingsPage onBack={goHome} onOpenItem={openItem} />
          )}

          {screen.name === 'batch' && (
            <BatchUpdatePage onBack={goHome} />
          )}
        </div>

        <ItemFormSheet
          open={showAdd}
          item={null}
          onClose={() => setShowAdd(false)}
          onSaved={() => {
            setShowAdd(false);
          }}
        />

        <ItemFormSheet
          open={!!editItemId}
          item={editItemData?.item ?? null}
          onClose={() => setEditItemId(null)}
          onSaved={() => {
            setEditItemId(null);
          }}
        />
      </div>
    </ToastProvider>
  );
}
