#!/usr/bin/env python3
"""
Forage — Upload Persian Recipe Images to Supabase Storage

Uploads local `ai-iranian-NNN.webp` (or .jpg/.jpeg/.png) files to a public
Supabase Storage bucket (default: `recipe-images`) and updates `image_url`
on matching `source='ai-generated'` rows in `public.recipes`.

Safe to run incrementally (e.g. upload the first 13 now, then the other 37
later using the exact same command).

USAGE:
    pip install supabase
    SUPABASE_SERVICE_KEY=your_service_role_key \\
      python3 scripts/upload-iranian-images.py --dir /path/to/persian-recipe-images

    Optional:
      --bucket NAME   Storage bucket name (default: recipe-images)
      --dry-run       List files and target rows without writing to Supabase
"""

import argparse
import mimetypes
import os
import re
import sys

FILE_RE = re.compile(r"^(ai-iranian-\d{3})\.(webp|jpg|jpeg|png)$", re.IGNORECASE)
CONTENT_TYPES = {
    "webp": "image/webp",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
}


def _env_file_value(name):
    """Read NAME=value from the repo's .env (used as a fallback for the project URL)."""
    try:
        env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")
        with open(env_path, encoding="utf-8") as fh:
            for line in fh:
                if line.startswith(name + "="):
                    return line.split("=", 1)[1].strip()
    except OSError:
        pass
    return None


def collect_images(image_dir):
    if not os.path.isdir(image_dir):
        print(f"Error: directory not found: {image_dir}")
        sys.exit(1)

    items = []
    for name in sorted(os.listdir(image_dir)):
        match = FILE_RE.match(name)
        if not match:
            continue
        source_id = match.group(1).lower()
        ext = match.group(2).lower()
        items.append((source_id, name, os.path.join(image_dir, name), CONTENT_TYPES.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"))
    return items


def ensure_public_bucket(supabase, bucket_name):
    try:
        existing = supabase.storage.list_buckets()
        names = {getattr(b, "name", None) or (b.get("name") if isinstance(b, dict) else None) for b in existing}
        if bucket_name in names:
            return
    except Exception:
        pass

    try:
        supabase.storage.create_bucket(bucket_name, options={"public": True})
        print(f"Created public storage bucket: {bucket_name}")
    except Exception as exc:
        msg = str(exc).lower()
        if "already exists" not in msg and "duplicate" not in msg:
            raise


def main():
    parser = argparse.ArgumentParser(description="Upload Persian recipe images to Supabase Storage and update recipes.image_url")
    parser.add_argument("--dir", required=True, help="Directory containing ai-iranian-NNN.webp/.jpg/.png files")
    parser.add_argument("--bucket", default="recipe-images", help="Public Supabase Storage bucket name (default: recipe-images)")
    parser.add_argument("--dry-run", action="store_true", help="Report planned uploads without calling Supabase")
    args = parser.parse_args()

    items = collect_images(args.dir)
    if not items:
        print(f"No ai-iranian-NNN.(webp|jpg|jpeg|png) files found in {args.dir}")
        sys.exit(1)

    total_kb = sum(os.path.getsize(path) for _, _, path, _ in items) / 1024
    print(f"Found {len(items)} image(s) ({total_kb:.1f} KB total) in {args.dir}")

    if args.dry_run:
        for source_id, name, path, ctype in items:
            print(f"  [dry-run] {name} -> {args.bucket}/{name} ({ctype}, {os.path.getsize(path)/1024:.1f} KB) => recipes.source_id='{source_id}'")
        print("\nDry run complete. No changes written.")
        return

    supabase_url = (
        os.environ.get("SUPABASE_URL")
        or os.environ.get("VITE_SUPABASE_URL")
        or _env_file_value("VITE_SUPABASE_URL")
    )
    service_key = os.environ.get("SUPABASE_SERVICE_KEY")
    if not supabase_url:
        print("Error: set SUPABASE_URL (or VITE_SUPABASE_URL in the repo's .env).")
        sys.exit(1)
    if not service_key:
        print("Error: SUPABASE_SERVICE_KEY environment variable is required (unless --dry-run).")
        sys.exit(1)

    try:
        from supabase import create_client
    except ImportError:
        print("Missing dependency. Run: pip install supabase")
        sys.exit(1)

    supabase = create_client(supabase_url, service_key)
    ensure_public_bucket(supabase, args.bucket)
    storage = supabase.storage.from_(args.bucket)

    updated = 0
    for source_id, name, path, ctype in items:
        with open(path, "rb") as fh:
            data = fh.read()
        storage.upload(
            path=name,
            file=data,
            file_options={"content-type": ctype, "upsert": "true"},
        )
        public_url = storage.get_public_url(name).rstrip("?")
        res = (
            supabase.table("recipes")
            .update({"image_url": public_url})
            .eq("source_id", source_id)
            .eq("source", "ai-generated")
            .execute()
        )
        rows = len(res.data) if res.data else 0
        updated += rows
        print(f"  Uploaded {name} -> updated {rows} row(s) for {source_id}")

    print(f"\nDone. Uploaded {len(items)} image(s), updated {updated} recipe row(s).")


if __name__ == "__main__":
    main()
