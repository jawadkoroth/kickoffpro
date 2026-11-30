'use client';

import { useRef, useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { getPublicUrl, deleteFile } from '@/lib/media';
import styles from './productEditor.module.css';

interface ProductVideoManagerProps {
  value: string[];
  onChange: (urls: string[]) => void;
  maxVideos?: number;
}

export default function ProductVideoManager({
  value,
  onChange,
  maxVideos = 3,
}: ProductVideoManagerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRefs = useRef<Record<number, HTMLVideoElement | null>>({});
  const [urlInput, setUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const canAddMore = value.length < maxVideos;

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!canAddMore) {
      setError(`Maximum ${maxVideos} videos allowed.`);
      return;
    }

    const allowed = ['video/mp4', 'video/webm', 'video/quicktime'];
    if (!allowed.includes(file.type)) {
      setError('Unsupported format. Please upload MP4, WebM, or MOV.');
      return;
    }

    if (file.size > 35 * 1024 * 1024) {
      setError('Video file exceeds 35 MB limit.');
      return;
    }

    setError('');
    setUploading(true);
    try {
      const signRes = await fetch('/api/admin/upload/signed-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType: file.type,
          fileSize: file.size,
          folder: 'videos',
        }),
      });
      const signData = await signRes.json().catch(() => ({}));
      if (!signRes.ok || !signData.signedUrl || !signData.path) {
        throw new Error(signData.error || 'Failed to prepare upload');
      }

      const putRes = await fetch(signData.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });

      if (!putRes.ok) {
        throw new Error(`Storage upload failed (${putRes.status})`);
      }

      onChange([...value, signData.path]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload video');
    } finally {
      setUploading(false);
    }
  }

  function handleAddUrl() {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (!canAddMore) {
      setError(`Maximum ${maxVideos} videos allowed.`);
      return;
    }
    if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://') && !trimmed.startsWith('/')) {
      setError('Video URL must start with https://, http://, or /');
      return;
    }
    setError('');
    onChange([...value, trimmed]);
    setUrlInput('');
  }

  async function handleRemove(idx: number) {
    const target = value[idx];
    const next = value.filter((_, i) => i !== idx);
    onChange(next);
    if (target && !target.startsWith('http') && !target.startsWith('/')) {
      deleteFile(target).catch(() => {});
    }
  }

  return (
    <div className={styles.fieldStack}>
      <div className={styles.chipRow}>
        <input
          ref={inputRef}
          type="file"
          accept="video/mp4,video/webm,video/quicktime"
          onChange={handleFileSelect}
          style={{ display: 'none' }}
        />
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={uploading || !canAddMore}
          onClick={() => inputRef.current?.click()}
        >
          <Upload size={13} />
          {uploading ? 'Uploading Video...' : 'Upload MP4 / WebM'}
        </button>
        <span className={styles.labelHint}>Max 35 MB · Up to {maxVideos} clips</span>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <input
          type="url"
          className={styles.input}
          placeholder="Or paste external MP4 / WebM URL (https://...)"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          disabled={!canAddMore}
        />
        <button
          type="button"
          className={styles.btnSecondary}
          disabled={!canAddMore || !urlInput.trim()}
          onClick={handleAddUrl}
        >
          <Plus size={13} />
          Add URL
        </button>
      </div>

      {error && (
        <div className={`${styles.banner} ${styles.bannerError}`}>{error}</div>
      )}

      {value.length > 0 && (
        <div className={styles.videoGrid}>
          {value.map((src, idx) => (
            <div key={`${src}-${idx}`} className={styles.videoCard}>
              <video
                ref={(el) => {
                  videoRefs.current[idx] = el;
                }}
                src={getPublicUrl(src)}
                controls
                muted
                playsInline
                preload="metadata"
                onPlay={() => {
                  for (const [k, el] of Object.entries(videoRefs.current)) {
                    if (Number(k) !== idx && el && !el.paused) {
                      el.pause();
                    }
                  }
                }}
                className={styles.videoEl}
              />
              <div className={styles.highlightRowTop}>
                <span className={styles.labelHint}>Clip #{idx + 1}</span>
                <button
                  type="button"
                  className={styles.btnGhostDanger}
                  onClick={() => handleRemove(idx)}
                >
                  <Trash2 size={12} />
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
