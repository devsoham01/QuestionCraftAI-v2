import {
  BookOpenCheck,
  Database,
  FileText,
  LayoutDashboard,
  Menu,
  ScanText,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AppRoute } from '../types';

interface SidebarProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  questionCount: number;
  paperCount: number;
  ocrDocCount: number;
  mobileOpen: boolean;
  onToggleMobile: (open: boolean) => void;
}

export function Sidebar({
  activeRoute,
  onNavigate,
  questionCount,
  paperCount,
  ocrDocCount,
  mobileOpen,
  onToggleMobile,
}: SidebarProps) {
  const navItems: Array<{
    route: AppRoute;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { route: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { route: 'ocr', label: 'OCR Studio', icon: ScanText, badge: ocrDocCount || undefined },
    { route: 'bank', label: 'Question Bank', icon: Database, badge: questionCount || undefined },
    { route: 'builder', label: 'Paper Builder', icon: FileText, badge: paperCount || undefined },
  ];

  const handleNav = (route: AppRoute) => {
    onNavigate(route);
    onToggleMobile(false);
  };

  return (
    <>
      <div className="mobile-topbar no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="brand-mark" style={{ width: 30, height: 30 }}>
            <BookOpenCheck size={16} />
          </div>
          <span style={{ fontWeight: 700, fontSize: 15 }}>QuestionCraft AI</span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Toggle menu"
          style={{ color: '#fff' }}
          onClick={() => onToggleMobile(!mobileOpen)}
        >
          {mobileOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      <div
        className={`sidebar-backdrop no-print ${mobileOpen ? 'open' : ''}`}
        onClick={() => onToggleMobile(false)}
      />

      <aside className={`sidebar no-print ${mobileOpen ? 'open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-brand">
          <div className="brand-mark">
            <BookOpenCheck size={19} />
          </div>
          <div>
            <div className="brand-title">QuestionCraft AI</div>
            <div className="brand-subtitle">OCR &amp; Exam Paper Studio</div>
          </div>
        </div>

        <nav className="sidebar-nav">
          <div className="nav-section-label">Workflow</div>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.route;
            return (
              <button
                key={item.route}
                id={`nav-${item.route}`}
                type="button"
                className={`nav-item ${active ? 'active' : ''}`}
                onClick={() => handleNav(item.route)}
              >
                <Icon size={17} />
                <span className="nav-item-label">{item.label}</span>
                {item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="privacy-note">
            <ShieldCheck size={15} />
            <span>
              <strong>Local &amp; Private OCR.</strong> Documents and question banks stay on your device.
            </span>
          </div>
          <div style={{ paddingLeft: 4, fontSize: 11, color: '#7a8f98' }}>
            বাংলা &amp; English · Tesseract LSTM
          </div>
        </div>
      </aside>
    </>
  );
}
