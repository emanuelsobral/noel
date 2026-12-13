use std::collections::BTreeMap;
use std::path::Path;

/// Maximum uncompressed size allowed for a single LevelDB data/index block (16 MiB).
const MAX_SNAPPY_OUTPUT_BYTES: usize = 16 * 1024 * 1024;
const WAL_BLOCK_SIZE: usize = 32 * 1024;

#[derive(Debug, Clone)]
struct LevelDbEntry {
    user_key: String,
    value_type: u8, // 0 = deletion tombstone, 1 = value
    seq: u64,
    value: Vec<u8>,
}

/// Reads all `.ldb`, `.sst`, and `.log` files in a LevelDB directory (read-only, never touching `LOCK`)
/// and returns the latest non-deleted values whose keys start with `key_prefix`.
pub fn read_latest_prefix_values(
    db_dir: &Path,
    key_prefix: &[u8],
) -> Result<BTreeMap<String, Vec<u8>>, std::io::Error> {
    let mut latest: BTreeMap<String, (u64, u8, Vec<u8>)> = BTreeMap::new();

    for entry in std::fs::read_dir(db_dir)?.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(str::to_ascii_lowercase)
            .unwrap_or_default();

        let entries = match ext.as_str() {
            "ldb" | "sst" => match std::fs::read(&path) {
                Ok(bytes) => parse_sstable(&bytes, key_prefix),
                Err(_) => continue,
            },
            "log" => match std::fs::read(&path) {
                Ok(bytes) => parse_wal(&bytes, key_prefix),
                Err(_) => continue,
            },
            _ => continue,
        };

        for item in entries {
            let replace = match latest.get(&item.user_key) {
                None => true,
                Some((prev_seq, _, _)) => item.seq >= *prev_seq,
            };
            if replace {
                latest.insert(item.user_key, (item.seq, item.value_type, item.value));
            }
        }
    }

    let mut active = BTreeMap::new();
    for (k, (_, val_type, val)) in latest {
        if val_type == 1 {
            active.insert(k, val);
        }
    }
    Ok(active)
}

fn read_varint64(buf: &[u8], pos: &mut usize) -> Option<u64> {
    let mut val = 0u64;
    let mut shift = 0u32;
    while *pos < buf.len() && shift <= 63 {
        let b = *buf.get(*pos)?;
        *pos += 1;
        val |= u64::from(b & 0x7f) << shift;
        if (b & 0x80) == 0 {
            return Some(val);
        }
        shift += 7;
    }
    None
}

fn read_u32_le(buf: &[u8], offset: usize) -> Option<u32> {
    let slice = buf.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u64_le(buf: &[u8], offset: usize) -> Option<u64> {
    let slice = buf.get(offset..offset + 8)?;
    Some(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

fn read_u16_le(buf: &[u8], offset: usize) -> Option<u16> {
    let slice = buf.get(offset..offset + 2)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

/// Pure safe Rust Snappy raw block decompressor (RFC format used by LevelDB SSTables).
pub(crate) fn snappy_uncompress(src: &[u8]) -> Option<Vec<u8>> {
    let mut pos = 0usize;
    let ulen = usize::try_from(read_varint64(src, &mut pos)?).ok()?;
    if ulen > MAX_SNAPPY_OUTPUT_BYTES {
        return None;
    }

    let mut out = Vec::with_capacity(ulen);
    while pos < src.len() && out.len() < ulen {
        let tag = *src.get(pos)?;
        pos += 1;
        match tag & 0x03 {
            // Literal
            0 => {
                let mut len = usize::from(tag >> 2) + 1;
                if len == 61 {
                    len = usize::from(*src.get(pos)?) + 1;
                    pos += 1;
                } else if len == 62 {
                    let v = read_u16_le(src, pos)?;
                    pos += 2;
                    len = usize::from(v) + 1;
                } else if len == 63 {
                    let b0 = usize::from(*src.get(pos)?);
                    let b1 = usize::from(*src.get(pos + 1)?);
                    let b2 = usize::from(*src.get(pos + 2)?);
                    pos += 3;
                    len = (b0 | (b1 << 8) | (b2 << 16)) + 1;
                } else if len == 64 {
                    let v = read_u32_le(src, pos)?;
                    pos += 4;
                    len = usize::try_from(v).ok()?.checked_add(1)?;
                }
                let end = pos.checked_add(len)?;
                let literal = src.get(pos..end)?;
                if out.len().checked_add(literal.len())? > ulen {
                    return None;
                }
                out.extend_from_slice(literal);
                pos = end;
            }
            // Copy with 1-byte offset
            1 => {
                let len = usize::from((tag >> 2) & 0x07) + 4;
                let low = usize::from(*src.get(pos)?);
                pos += 1;
                let offset = (usize::from(tag & 0xe0) << 3) | low;
                copy_from_history(&mut out, offset, len, ulen)?;
            }
            // Copy with 2-byte offset
            2 => {
                let len = usize::from(tag >> 2) + 1;
                let offset = usize::from(read_u16_le(src, pos)?);
                pos += 2;
                copy_from_history(&mut out, offset, len, ulen)?;
            }
            // Copy with 4-byte offset
            _ => {
                let len = usize::from(tag >> 2) + 1;
                let offset = usize::try_from(read_u32_le(src, pos)?).ok()?;
                pos += 4;
                copy_from_history(&mut out, offset, len, ulen)?;
            }
        }
    }

    Some(out)
}

fn copy_from_history(out: &mut Vec<u8>, offset: usize, len: usize, max_len: usize) -> Option<()> {
    if offset == 0 || offset > out.len() || out.len().checked_add(len)? > max_len {
        return None;
    }
    for _ in 0..len {
        let idx = out.len().checked_sub(offset)?;
        let byte = *out.get(idx)?;
        out.push(byte);
    }
    Some(())
}

fn parse_block(file_bytes: &[u8], offset: usize, size: usize) -> Option<Vec<(Vec<u8>, Vec<u8>)>> {
    let block_end = offset.checked_add(size)?;
    let block_slice = file_bytes.get(offset..block_end)?;
    let compression_type = *file_bytes.get(block_end)?;

    let owned: Vec<u8>;
    let data: &[u8] = match compression_type {
        0 => block_slice,
        1 => {
            owned = snappy_uncompress(block_slice)?;
            &owned
        }
        _ => return None,
    };

    if data.len() < 4 {
        return None;
    }
    let num_restarts = usize::try_from(read_u32_le(data, data.len() - 4)?).ok()?;
    let trailer_bytes = num_restarts.checked_mul(4)?.checked_add(4)?;
    let limit = data.len().checked_sub(trailer_bytes)?;

    let mut pos = 0usize;
    let mut last_key: Vec<u8> = Vec::new();
    let mut entries = Vec::new();

    while pos < limit {
        let shared = usize::try_from(read_varint64(data, &mut pos)?).ok()?;
        let non_shared = usize::try_from(read_varint64(data, &mut pos)?).ok()?;
        let val_len = usize::try_from(read_varint64(data, &mut pos)?).ok()?;

        if shared > last_key.len() {
            return None;
        }
        let key_delta = data.get(pos..pos.checked_add(non_shared)?)?;
        pos += non_shared;
        let val_slice = data.get(pos..pos.checked_add(val_len)?)?;
        pos += val_len;

        let mut full_key = Vec::with_capacity(shared + non_shared);
        full_key.extend_from_slice(&last_key[..shared]);
        full_key.extend_from_slice(key_delta);
        last_key = full_key.clone();

        entries.push((full_key, val_slice.to_vec()));
    }

    Some(entries)
}

fn parse_sstable(bytes: &[u8], key_prefix: &[u8]) -> Vec<LevelDbEntry> {
    if bytes.len() < 48 {
        return Vec::new();
    }
    let footer = &bytes[bytes.len() - 48..];
    let mut pos = 0usize;
    // Skip metaindex handle
    if read_varint64(footer, &mut pos).is_none() || read_varint64(footer, &mut pos).is_none() {
        return Vec::new();
    }
    let (Some(idx_off), Some(idx_sz)) = (
        read_varint64(footer, &mut pos).and_then(|v| usize::try_from(v).ok()),
        read_varint64(footer, &mut pos).and_then(|v| usize::try_from(v).ok()),
    ) else {
        return Vec::new();
    };

    let Some(idx_entries) = parse_block(bytes, idx_off, idx_sz) else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut prev_sep_past_prefix = false;

    for (sep_ikey, handle) in idx_entries {
        if prev_sep_past_prefix {
            // Since keys are strictly sorted across blocks and the previous block's separator
            // was already strictly greater than `key_prefix` (and didn't start with it),
            // no subsequent data block in this SSTable can contain keys matching `key_prefix`.
            break;
        }

        if !key_prefix.is_empty() && sep_ikey.len() >= 8 {
            let sep_user_key = &sep_ikey[..sep_ikey.len() - 8];
            if sep_user_key < key_prefix {
                // Entire data block is strictly before `key_prefix` — skip without Snappy decompression!
                continue;
            }
            if !sep_user_key.starts_with(key_prefix) && sep_user_key > key_prefix {
                // This block might still contain matching keys at its start, so we read it,
                // then stop immediately before the next block.
                prev_sep_past_prefix = true;
            }
        }

        let mut hp = 0usize;
        let (Some(b_off), Some(b_sz)) = (
            read_varint64(&handle, &mut hp).and_then(|v| usize::try_from(v).ok()),
            read_varint64(&handle, &mut hp).and_then(|v| usize::try_from(v).ok()),
        ) else {
            continue;
        };
        let Some(data_entries) = parse_block(bytes, b_off, b_sz) else {
            continue;
        };
        for (ikey, val) in data_entries {
            if ikey.len() < 8 {
                continue;
            }
            let raw_user_key = &ikey[..ikey.len() - 8];
            if !raw_user_key.starts_with(key_prefix) {
                continue;
            }
            let Some(tag) = read_u64_le(&ikey, ikey.len() - 8) else {
                continue;
            };
            let value_type = (tag & 0xff) as u8;
            let seq = tag >> 8;
            if let Ok(user_key) = String::from_utf8(raw_user_key.to_vec()) {
                out.push(LevelDbEntry {
                    user_key,
                    value_type,
                    seq,
                    value: val,
                });
            }
        }
    }

    out
}

fn parse_wal(bytes: &[u8], key_prefix: &[u8]) -> Vec<LevelDbEntry> {
    let mut pos = 0usize;
    let mut current: Vec<u8> = Vec::new();
    let mut records: Vec<Vec<u8>> = Vec::new();

    while pos + 7 <= bytes.len() {
        let rem = WAL_BLOCK_SIZE - (pos % WAL_BLOCK_SIZE);
        if rem < 7 {
            pos += rem;
            continue;
        }
        let Some(len) = read_u16_le(bytes, pos + 4).map(usize::from) else {
            break;
        };
        let Some(&rec_type) = bytes.get(pos + 6) else {
            break;
        };
        let payload_start = pos + 7;
        let Some(payload_end) = payload_start.checked_add(len) else {
            break;
        };
        let Some(payload) = bytes.get(payload_start..payload_end) else {
            break;
        };
        pos = payload_end;

        match rec_type {
            // Full
            1 => {
                current.clear();
                records.push(payload.to_vec());
            }
            // First
            2 => {
                current.clear();
                current.extend_from_slice(payload);
            }
            // Middle
            3 => {
                current.extend_from_slice(payload);
            }
            // Last
            4 => {
                current.extend_from_slice(payload);
                records.push(std::mem::take(&mut current));
            }
            // Zero-padded trailer at end of block
            0 => {
                let skip = WAL_BLOCK_SIZE - (pos % WAL_BLOCK_SIZE);
                if skip < WAL_BLOCK_SIZE {
                    pos = pos.saturating_add(skip);
                }
            }
            _ => {}
        }
    }

    let mut out = Vec::new();
    for rec in records {
        if rec.len() < 12 {
            continue;
        }
        let (Some(base_seq), Some(count)) = (read_u64_le(&rec, 0), read_u32_le(&rec, 8)) else {
            continue;
        };
        let mut p = 12usize;
        for i in 0..count {
            let Some(&value_type) = rec.get(p) else {
                break;
            };
            p += 1;
            let Some(klen) = read_varint64(&rec, &mut p).and_then(|v| usize::try_from(v).ok())
            else {
                break;
            };
            let Some(raw_key) = rec.get(p..p.saturating_add(klen)) else {
                break;
            };
            p += klen;

            let val = if value_type == 1 {
                let Some(vlen) = read_varint64(&rec, &mut p).and_then(|v| usize::try_from(v).ok())
                else {
                    break;
                };
                let Some(raw_val) = rec.get(p..p.saturating_add(vlen)) else {
                    break;
                };
                p += vlen;
                raw_val.to_vec()
            } else {
                Vec::new()
            };

            if raw_key.starts_with(key_prefix)
                && let Ok(user_key) = String::from_utf8(raw_key.to_vec())
            {
                out.push(LevelDbEntry {
                    user_key,
                    value_type,
                    seq: base_seq.saturating_add(u64::from(i)),
                    value: val,
                });
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;

    fn push_varint(out: &mut Vec<u8>, mut v: u64) {
        loop {
            let mut b = (v & 0x7f) as u8;
            v >>= 7;
            if v != 0 {
                b |= 0x80;
            }
            out.push(b);
            if v == 0 {
                break;
            }
        }
    }

    fn make_wal_batch(seq: u64, ops: &[(u8, &[u8], &[u8])]) -> Vec<u8> {
        let mut payload = Vec::new();
        payload.extend_from_slice(&seq.to_le_bytes());
        payload.extend_from_slice(&(ops.len() as u32).to_le_bytes());
        for (ty, key, val) in ops {
            payload.push(*ty);
            push_varint(&mut payload, key.len() as u64);
            payload.extend_from_slice(key);
            if *ty == 1 {
                push_varint(&mut payload, val.len() as u64);
                payload.extend_from_slice(val);
            }
        }

        let mut rec = Vec::new();
        rec.extend_from_slice(&0u32.to_le_bytes()); // crc placeholder (unused by reader)
        rec.extend_from_slice(&(payload.len() as u16).to_le_bytes());
        rec.push(1u8); // Full record
        rec.extend_from_slice(&payload);
        rec
    }

    #[test]
    fn wal_reader_applies_sequence_order_and_deletions_for_prefix_only()
    -> Result<(), Box<dyn std::error::Error>> {
        let dir = TempDir::new()?;
        let mut wal = Vec::new();
        wal.extend_from_slice(&make_wal_batch(
            1,
            &[
                (1, b"!games!steam:949230", br#"{"title":"Old"}"#),
                (1, b"!games!steam:111", br#"{"title":"ToDelete"}"#),
                (1, b"!auth!token", br#"{"accessToken":"secret"}"#),
            ],
        ));
        wal.extend_from_slice(&make_wal_batch(
            10,
            &[
                (
                    1,
                    b"!games!steam:949230",
                    br#"{"title":"Cities: Skylines II","isDeleted":false}"#,
                ),
                (0, b"!games!steam:111", b""),
            ],
        ));
        std::fs::write(dir.path().join("000001.log"), wal)?;

        let values = read_latest_prefix_values(dir.path(), b"!games!")?;
        assert_eq!(values.len(), 1);
        let raw = values
            .get("!games!steam:949230")
            .ok_or("missing expected key")?;
        assert!(String::from_utf8_lossy(raw).contains("Cities: Skylines II"));
        Ok(())
    }

    #[test]
    fn snappy_uncompresses_literal_and_copy_backreference() {
        // Uncompressed length 10 ("abcabcabca"):
        // literal "abc" (len=3 -> tag = (2 << 2) | 0 = 0x08), then 1-byte copy len=7, offset=3 (tag = ((7-4) << 2) | 1 = 0x0d, off=3)
        let compressed = [10u8, 0x08, b'a', b'b', b'c', 0x0d, 3];
        let out = snappy_uncompress(&compressed);
        assert_eq!(out.as_deref(), Some(b"abcabcabca".as_slice()));
    }
}
