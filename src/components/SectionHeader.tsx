import type { ReactNode } from "react";

interface SectionHeaderProps {
  category: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}

/** Section-specific context and actions. Navigation stays in the shared layout. */
export default function SectionHeader({ category, title, description, children }: SectionHeaderProps) {
  return (
    <div className="ws-section-title">
      <div>
        <div className="ws-subtitle">{category}</div>
        <h1>{title}</h1>
        <p className="app-text-muted">{description}</p>
      </div>
      {children}
    </div>
  );
}
