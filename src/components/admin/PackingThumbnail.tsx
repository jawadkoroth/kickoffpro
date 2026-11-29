'use client';

import { useState } from 'react';

interface PackingThumbnailProps {
  src?: string | null;
  alt: string;
  width?: number;
  height?: number;
  href?: string | null;
}

export default function PackingThumbnail({
  src,
  alt,
  width = 64,
  height = 76,
  href,
}: PackingThumbnailProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(src) && !imgFailed;

  const boxStyle: React.CSSProperties = {
    width,
    height,
    borderRadius: 7,
    border: '1px solid #E2E8F0',
    backgroundColor: '#F8FAFC',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  };

  const inner = showImage ? (
    <img
      src={src!}
      alt={alt}
      onError={() => setImgFailed(true)}
      style={{
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        display: 'block',
      }}
    />
  ) : (
    <svg
      width={Math.round(width * 0.42)}
      height={Math.round(width * 0.42)}
      viewBox="0 0 24 24"
      fill="none"
      stroke="#94A3B8"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20.38 3.46L16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
    </svg>
  );

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={`View ${alt} on storefront`}
        style={{
          ...boxStyle,
          textDecoration: 'none',
          cursor: 'pointer',
        }}
      >
        {inner}
      </a>
    );
  }

  return <div style={boxStyle}>{inner}</div>;
}
