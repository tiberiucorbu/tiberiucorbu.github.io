#!/usr/bin/env python3
import sys, os, struct, math, re, sqlite3, json, uuid
from datetime import datetime
from PIL import Image
import io

DB_PATH = '/storage/emulated/0/.syncthing/Lamebook/hoard.sqlite'
MEDIA_DIR = '/storage/emulated/0/.syncthing/Lamebook/media'
CAMERA_DIR = '/storage/emulated/0/DCIM/Camera'

def extract_exif(filepath):
    with open(filepath, 'rb') as f:
        data = f.read(1048576)
    if len(data) < 14 or data[:2] != b'\xff\xd8':
        return None
    offset = 2
    length = len(data)
    while offset < length - 2:
        if data[offset] != 0xff: break
        marker = struct.unpack('>H', data[offset:offset+2])[0]
        offset += 2
        if marker in (0xffd8, 0xffd9, 0xff01) or (0xffd0 <= marker <= 0xffd7): continue
        if marker == 0xffda: break
        if offset + 2 > length: break
        seg_len = struct.unpack('>H', data[offset:offset+2])[0]
        if marker == 0xffe1 and seg_len >= 8 and data[offset+2:offset+8] == b'Exif\x00\x00':
            tiff_start = offset + 8
            is_little = (data[tiff_start:tiff_start+2] == b'II')
            fmt = '<' if is_little else '>'
            ifd0_offset = struct.unpack(fmt + 'I', data[tiff_start+4:tiff_start+8])[0]
            ifd_pos = tiff_start + ifd0_offset
            num_entries = struct.unpack(fmt + 'H', data[ifd_pos:ifd_pos+2])[0]
            ifd_pos += 2
            gps_offset = 0
            exif_ifd_offset = 0
            for i in range(num_entries):
                ep = ifd_pos + i * 12
                tag = struct.unpack(fmt + 'H', data[ep:ep+2])[0]
                if tag == 0x8825: gps_offset = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0]
                elif tag == 0x8769: exif_ifd_offset = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0]
            
            date_str = None
            if exif_ifd_offset:
                e_entries = struct.unpack(fmt + 'H', data[exif_ifd_offset:exif_ifd_offset+2])[0]
                ep_start = exif_ifd_offset + 2
                for i in range(e_entries):
                    ep = ep_start + i * 12
                    tag = struct.unpack(fmt + 'H', data[ep:ep+2])[0]
                    if tag == 0x9003:
                        cnt = struct.unpack(fmt + 'I', data[ep+4:ep+8])[0]
                        voff = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0] if cnt > 4 else (ep+8)
                        date_str = data[voff:voff+cnt].decode('ascii', errors='ignore').strip('\x00').strip()
            
            lat, lon, alt = None, None, None
            lat_ref, lon_ref = '', ''
            if gps_offset:
                g_entries = struct.unpack(fmt + 'H', data[gps_offset:gps_offset+2])[0]
                gp = gps_offset + 2
                for i in range(g_entries):
                    ep = gp + i * 12
                    tag = struct.unpack(fmt + 'H', data[ep:ep+2])[0]
                    if tag == 0x0001: lat_ref = chr(data[ep+8])
                    elif tag == 0x0002:
                        voff = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0]
                        d_n, d_d = struct.unpack(fmt + 'II', data[voff:voff+8])
                        m_n, m_d = struct.unpack(fmt + 'II', data[voff+8:voff+16])
                        s_n, s_d = struct.unpack(fmt + 'II', data[voff+16:voff+24])
                        lat = (d_n/d_d if d_d else 0) + (m_n/m_d if m_d else 0)/60.0 + (s_n/s_d if s_d else 0)/3600.0
                    elif tag == 0x0003: lon_ref = chr(data[ep+8])
                    elif tag == 0x0004:
                        voff = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0]
                        d_n, d_d = struct.unpack(fmt + 'II', data[voff:voff+8])
                        m_n, m_d = struct.unpack(fmt + 'II', data[voff+8:voff+16])
                        s_n, s_d = struct.unpack(fmt + 'II', data[voff+16:voff+24])
                        lon = (d_n/d_d if d_d else 0) + (m_n/m_d if m_d else 0)/60.0 + (s_n/s_d if s_d else 0)/3600.0
                    elif tag == 0x0006:
                        voff = tiff_start + struct.unpack(fmt + 'I', data[ep+8:ep+12])[0]
                        num, den = struct.unpack(fmt + 'II', data[voff:voff+8])
                        alt = num / den if den else 0
            if lat and lat_ref == 'S': lat = -lat
            if lon and lon_ref == 'W': lon = -lon
            return {'lat': lat, 'lon': lon, 'alt': alt, 'date': date_str}
        offset += seg_len
    return None

def dist_km(lat1, lon1, lat2, lon2):
    R = 6371
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1))*math.cos(math.radians(lat2))*math.sin(dlon/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))

def format_coords(lat, lon):
    ns = 'N' if lat >= 0 else 'S'
    ew = 'E' if lon >= 0 else 'W'
    return f"{abs(lat):.4f}°{ns}, {abs(lon):.4f}°{ew}"

def downscale_image(input_path, max_dim=900, quality=75):
    try:
        with Image.open(input_path) as img:
            img.draft('RGB', (max_dim, max_dim))
            w, h = img.size
            if max(w, h) > max_dim:
                scale = max_dim / max(w, h)
                w, h = int(w * scale), int(h * scale)
                img = img.resize((w, h), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format='WEBP', quality=quality)
            return out.getvalue()
    except Exception as e:
        print(f"Downscale error on {input_path}: {e}")
        return None

def main():
    trip_code = '4MS' if len(sys.argv) < 2 else sys.argv[1].upper().replace('#', '')
    source_dir = CAMERA_DIR if len(sys.argv) < 3 else sys.argv[2]
    
    print(f"==> Ingesting photos for #{trip_code} from {source_dir}...")
    
    # 1. Collect candidate files from Oct 31 and Nov 01
    all_files = sorted(os.listdir(source_dir))
    candidates = [f for f in all_files if (f.startswith('PXL_20261031') or f.startswith('PXL_20261101')) and f.lower().endswith(('.jpg', '.jpeg'))]
    print(f"Found {len(candidates)} trip photos in {source_dir}")
    
    photos = []
    for f in candidates:
        filepath = os.path.join(source_dir, f)
        info = extract_exif(filepath)
        if info and info['lat'] is not None:
            m = re.search(r'(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})', f)
            if m:
                y, mo, d, hh, mm, ss = m.groups()
                dt = datetime(int(y), int(mo), int(d), int(hh), int(mm), int(ss))
                iso = f"{y}-{mo}-{d}T{hh}:{mm}:{ss}"
            else:
                dt = datetime.now()
                iso = dt.isoformat()
            photos.append({
                'name': f,
                'path': filepath,
                'lat': info['lat'],
                'lon': info['lon'],
                'alt': info['alt'],
                'dt': dt,
                'iso': iso
            })
    
    photos.sort(key=lambda x: x['dt'])
    print(f"Extracted intact EXIF GPS for {len(photos)} photos.")
    
    # Group into 1-hour time blocks
    window_minutes = 60
    groups = []
    cur_group = None
    for p in photos:
        add = False
        if cur_group:
            elapsed = (p['dt'] - cur_group['start_dt']).total_seconds() / 60.0
            if elapsed <= window_minutes:
                d = dist_km(cur_group['lat'], cur_group['lon'], p['lat'], p['lon'])
                if d <= 2.5:
                    add = True
        if add:
            cur_group['photos'].append(p)
            cur_group['end_dt'] = p['dt']
        else:
            cur_group = {
                'start_dt': p['dt'],
                'end_dt': p['dt'],
                'lat': p['lat'],
                'lon': p['lon'],
                'alt': p['alt'],
                'photos': [p]
            }
            groups.append(cur_group)
    
    print(f"Clustered into {len(groups)} distinct location steps.")
    
    # Connect to SQLite
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("SELECT stats_json FROM entities WHERE code=?", (trip_code,))
    row = c.fetchone()
    if not row:
        print(f"Entity #{trip_code} not found in {DB_PATH}!")
        return
    
    stats = json.loads(row[0] or '{}')
    
    location_steps = []
    os.makedirs(MEDIA_DIR, exist_ok=True)
    
    for idx, g in enumerate(groups):
        step_num = idx + 1
        coords_text = format_coords(g['lat'], g['lon'])
        step_title = f"Stop #{step_num} ({coords_text})"
        dur = int((g['end_dt'] - g['start_dt']).total_seconds() / 60)
        time_range_desc = f"{g['start_dt'].strftime('%b %d, %H:%M')} – {g['end_dt'].strftime('%H:%M')} ({dur}m)" if dur > 1 else f"{g['start_dt'].strftime('%b %d, %H:%M')}"
        
        step_photo_urls = []
        for pi, p in enumerate(g['photos']):
            blob_id = f"m_step_{trip_code.lower()}_{step_num:02d}_{pi}"
            webp_path = os.path.join(MEDIA_DIR, f"{blob_id}.webp")
            
            # Generate webp if not exists
            if not os.path.exists(webp_path):
                webp_bytes = downscale_image(p['path'], max_dim=900, quality=72)
                if webp_bytes:
                    with open(webp_path, 'wb') as wf:
                        wf.write(webp_bytes)
                    c.execute(
                        "INSERT OR REPLACE INTO media_blobs (id, mime, data, size, created_at) VALUES (?, ?, ?, ?, ?)",
                        (blob_id, 'image/webp', webp_bytes, len(webp_bytes), datetime.utcnow().isoformat() + 'Z')
                    )
            
            step_photo_urls.append(f"media/{blob_id}.webp")
        
        step = {
            'id': f"step_{trip_code.lower()}_{step_num:02d}",
            'name': step_title,
            'description': time_range_desc,
            'date': g['photos'][0]['iso'],
            'location': {
                'lat': round(g['lat'], 6),
                'lon': round(g['lon'], 6),
                'altitude': round(g['alt'], 1) if g['alt'] is not None else None,
                'text': step_title,
                'source': 'exif'
            },
            'photos': step_photo_urls,
            'transport': 'hike' if step_num not in (1, 11) else 'drive'
        }
        location_steps.append(step)
    
    stats['locationSteps'] = location_steps
    latest = location_steps[-1]
    stats['lastLocation'] = {
        'lat': latest['location']['lat'],
        'lon': latest['location']['lon'],
        'altitude': latest['location']['altitude'],
        'date': latest['date'],
        'text': latest['name']
    }
    
    # Save back to entities table
    c.execute("UPDATE entities SET stats_json=? WHERE code=?", (json.dumps(stats), trip_code))
    
    # Also add or update activity post
    c.execute(
        "INSERT OR REPLACE INTO activities (id, entity_code, type, text, media_json, stickers_json, comments_json, meta_json, date, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            f"act_ingest_{trip_code.lower()}",
            trip_code,
            'update',
            f"📍 Ingested {len(location_steps)} location step(s) with {len(photos)} photo(s) & 100% EXIF GPS",
            json.dumps([{'type': 'image', 'url': u} for u in [s['photos'][0] for s in location_steps if s['photos']][:6]]),
            '[]',
            '[]',
            json.dumps(stats['lastLocation']),
            datetime.utcnow().isoformat() + 'Z',
            datetime.utcnow().isoformat() + 'Z'
        )
    )
    
    conn.commit()
    conn.close()
    
    print(f"\n🎉 Successfully ingested {len(location_steps)} location steps with intact GPS into #{trip_code}!")
    for s in location_steps:
        print(f"  📍 {s['name']} | {s['description']} | ⛰️ {s['location']['altitude']}m | 📸 {len(s['photos'])} photo(s)")

if __name__ == '__main__':
    main()
