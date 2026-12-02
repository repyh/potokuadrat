"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { LuUpload, LuX } from "react-icons/lu";

import { formatBytes } from "@/contracts/format";

export interface UploadedFileItem {
  name: string;
  sizeBytes: number;
}

export interface FileDropzoneProps {
  id: string;
  label: string;
  hint: string;
  accept?: string;
  files: UploadedFileItem[];
  onAddFiles: (newFiles: UploadedFileItem[]) => void;
  onRemoveFile: (fileName: string) => void;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  error?: string;
}

export function FileDropzone({
  id,
  label,
  hint,
  accept = ".pdf,.jpg,.png",
  files,
  onAddFiles,
  onRemoveFile,
  disabled = false,
  loading = false,
  loadingLabel = "Uploading files…",
  error,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const isInactive = disabled || loading;

  const extractList = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) {
      return;
    }
    const items: UploadedFileItem[] = Array.from(fileList).map((f) => ({
      name: f.name,
      sizeBytes: f.size,
    }));
    onAddFiles(items);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    extractList(event.target.files);
    event.target.value = "";
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isInactive) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (!isInactive) {
      extractList(event.dataTransfer.files);
    }
  };

  return (
    <div className="ui-dropzone-wrap">
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`ui-dropzone ${isDragging ? "ui-dropzone-dragging" : ""} ${
          error ? "ui-dropzone-invalid" : ""
        } ${isInactive ? "ui-dropzone-disabled" : ""}`.trim()}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          multiple
          accept={accept}
          disabled={isInactive}
          onChange={handleChange}
          className="ui-dropzone-input"
        />
        <div className="ui-dropzone-copy">
          <LuUpload className="ui-dropzone-icon" aria-hidden="true" />
          <div>
            <p className="ui-dropzone-title">{loading ? loadingLabel : label}</p>
            <p className="ui-dropzone-hint">{hint}</p>
          </div>
        </div>
        <button
          type="button"
          disabled={isInactive}
          onClick={() => inputRef.current?.click()}
          className="ui-btn ui-btn-secondary ui-btn-sm"
        >
          Select files
        </button>
      </div>

      {error && (
        <p className="ui-field-error" role="alert">
          <span>{error}</span>
        </p>
      )}

      {files.length > 0 && (
        <ul className="ui-dropzone-list" aria-label="Selected files">
          {files.map((file) => (
            <li key={file.name} className="ui-dropzone-item">
              <span className="ui-dropzone-filename">{file.name}</span>
              <span className="ui-dropzone-filesize">{formatBytes(file.sizeBytes)}</span>
              <button
                type="button"
                disabled={isInactive}
                onClick={() => onRemoveFile(file.name)}
                aria-label={`Remove ${file.name}`}
                className="ui-dropzone-remove"
              >
                <LuX aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
