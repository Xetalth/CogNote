import { useEffect, useRef, useState } from "react";

export interface MenuItemDef {
  label: string;
  onClick: () => void;
  danger?: boolean;
  /** Sağda gösterilen kısayol ipucu */
  hint?: string;
  /** Tanımlıysa satır bir anahtar (toggle) olur: tıklayınca menü kapanmaz, anahtar kayarak durum değiştirir */
  checked?: boolean;
}

export interface MenuDef {
  id: string;
  label: string;
  /** "divider" bir ayırıcı çizgi koyar */
  items: (MenuItemDef | "divider")[];
}

interface MenuBarProps {
  menus: MenuDef[];
}

export function MenuBar({ menus }: MenuBarProps) {
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  // Son tıklanan anahtar: yalnızca o kullanıcı etkileşiminde animasyon oynar (menü açılışında değil)
  const [lastToggled, setLastToggled] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setActiveMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveMenu(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <nav className="menu-group" ref={ref}>
      {menus.map((menu) => (
        <div className="menu-item-wrapper" key={menu.id}>
          <button
            className={`menu-btn ${activeMenu === menu.id ? "active" : ""}`}
            onClick={() => setActiveMenu(activeMenu === menu.id ? null : menu.id)}
          >
            {menu.label}
          </button>
          {activeMenu === menu.id && (
            <div className="dropdown-menu">
              {menu.items.map((item, i) =>
                item === "divider" ? (
                  <div key={`d-${i}`} className="dropdown-divider" />
                ) : (
                  <div
                    key={item.label}
                    className={`dropdown-item ${item.danger ? "text-danger" : ""}`}
                    role={item.checked !== undefined ? "switch" : undefined}
                    aria-checked={item.checked}
                    onClick={() => {
                      if (item.checked !== undefined) {
                        setLastToggled(item.label);
                      } else {
                        setActiveMenu(null);
                      }
                      item.onClick();
                    }}
                  >
                    <span>{item.label}</span>
                    {item.hint && <span className="dropdown-hint">{item.hint}</span>}
                    {item.checked !== undefined && (
                      <span className={`toggle ${item.checked ? "on" : "off"} ${lastToggled === item.label ? "animate" : ""}`} aria-hidden="true">
                        <span className="toggle-knob" />
                      </span>
                    )}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </nav>
  );
}
