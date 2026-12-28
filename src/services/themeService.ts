export interface ThemeConfig {
  name: string;
  bgMain: string;
  bgSidebar: string;
  bgCard: string;
  primaryAccent: string; 
}

export const PRESET_THEMES: Record<string, ThemeConfig> = {
  defaultDark: {
    name: "Varsayılan",
    bgMain: "#0f172a",
    bgSidebar: "#1e293b",
    bgCard: "#334155",
    primaryAccent: "#38bdf8",
  },
  oledBlack: {
    name: "OLED Siyah",
    bgMain: "#000000",
    bgSidebar: "#0a0a0a",
    bgCard: "#171717",
    primaryAccent: "#22c55e",
  },
  dracula: {
    name: "Dracula",
    bgMain: "#1e1e2e",
    bgSidebar: "#252538",
    bgCard: "#313244",
    primaryAccent: "#cba6f7",
  },
  light: {
    name: "Açık",
    bgMain: "#f1f5f9",
    bgSidebar: "#ffffff",
    bgCard: "#ffffff",
    primaryAccent: "#0284c7",
  },
  nordic: {
    name: "Nord Buz Mavisi",
    bgMain: "#2e3440",
    bgSidebar: "#3b4252",
    bgCard: "#434c5e",
    primaryAccent: "#88c0d0",
  },
};

/** Rengin algılanan parlaklığı (0 = siyah, 255 = beyaz) */
function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

export const applyTheme = (theme: ThemeConfig) => {
  const root = document.documentElement;
  const isLight = luminance(theme.bgMain) > 150;
  root.style.setProperty("--bg-main", theme.bgMain);
  root.style.setProperty("--bg-sidebar", theme.bgSidebar);
  root.style.setProperty("--bg-column", theme.bgSidebar);
  root.style.setProperty("--bg-card", theme.bgCard);
  root.style.setProperty("--primary-accent", theme.primaryAccent);

  // Yazı ve çizgi renkleri arka plana göre seçilir
  root.dataset.theme = isLight ? "light" : "dark";
  root.style.setProperty("--text-main", isLight ? "#0f172a" : "#f8fafc");
  root.style.setProperty("--text-muted", isLight ? "#475569" : "#94a3b8");
  root.style.setProperty("--text-dim", isLight ? "#64748b" : "#64748b");
  root.style.setProperty("--border-subtle", isLight ? "#e2e8f0" : "#334155");
  root.style.setProperty("--border-card", isLight ? "#cbd5e1" : "#475569");

  localStorage.setItem("cognote_theme", JSON.stringify(theme));
};
