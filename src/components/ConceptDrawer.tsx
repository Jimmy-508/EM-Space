import React, { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { UnitMeta } from '../physics/constants';

interface ConceptDrawerProps {
  unit: UnitMeta;
}

export const ConceptDrawer: React.FC<ConceptDrawerProps> = ({ unit }) => {
  const [expanded, setExpanded] = useState(false);

  // Always collapse detailed explanation when switching units (zero cognitive clutter)
  useEffect(() => {
    setExpanded(false);
  }, [unit.id]);

  return (
    <footer className="em-concept-bar" aria-label="核心觀念歸納">
      <button
        type="button"
        className="em-concept-head"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
      >
        <div className="em-concept-summary">
          <span className="em-concept-badge">歸納</span>
          <span className="em-concept-sentence">{unit.coreTakeaway}</span>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <span style={{ fontSize: '0.85em', color: 'var(--text-secondary)' }}>
            {expanded ? '收合解說' : '原理解說'}
          </span>
          {expanded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </span>
      </button>

      {expanded && (
        <div className="em-concept-details">
          <ul>
            {unit.details.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}
    </footer>
  );
};
