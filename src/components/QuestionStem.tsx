import { splitStemSegments } from '../utils/textHelpers';

interface QuestionStemProps {
  text: string;
  variant?: 'card' | 'paper';
  suffix?: React.ReactNode;
}

export function QuestionStem({ text, variant = 'card', suffix }: QuestionStemProps) {
  const segments = splitStemSegments(text);
  const codeClass = variant === 'paper' ? 'paper-code-block' : 'q-code-block';
  const textClass = variant === 'paper' ? 'paper-q-text' : 'q-stem';

  if (segments.length === 1 && segments[0].kind === 'prose') {
    return (
      <div className={textClass}>
        {segments[0].content}
        {suffix}
      </div>
    );
  }

  return (
    <div className={textClass}>
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1;
        if (seg.kind === 'code') {
          return (
            <pre key={i} className={codeClass}>
              {seg.content}
            </pre>
          );
        }
        return (
          <div key={i} style={{ whiteSpace: 'pre-wrap' }}>
            {seg.content}
            {isLast ? suffix : null}
          </div>
        );
      })}
    </div>
  );
}
