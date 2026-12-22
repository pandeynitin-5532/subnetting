# Subnetting & IP Addressing Visualizer

> See the mask, not just the math.

A web toolkit for learning and planning IPv4/IPv6 addressing. It colors every bit of an address, builds VLSM plans, draws network topologies and generates Cisco IOS configs.

**Computer Networks Lab (Slot F1), VIT · Team 9:** Nitin Pandey (24BCE0369), Piyush Raj

## Features

| Tab | What it does |
|---|---|
| `subnet-calc` | Network, broadcast, mask, wildcard and host range; 32-bit network/host diagram; classful vs classless comparison |
| `vlsm` | Variable-length subnet allocation with a usage bar and wasted-host table, plus a click-to-split subnet tree |
| `topology` | Hub-and-spoke design with /30 router links, routing tables (default or specific routes) and Cisco IOS configs to copy or download |
| `supernet` | Route summarization: minimal route set and smallest covering supernet |
| `ipv6` | Splits an IPv6 prefix into subnets (shows the first 16) |
| `convert` | IPv4 to IPv4-mapped, 6to4 and NAT64 forms |
| `header` | Decodes an IPv4 header from hex and verifies its checksum (parsed with Scapy) |

## Tech stack

- **Frontend:** React 19, Vite, React Flow (`@xyflow/react`)
- **Backend:** Python, Flask, Flask-CORS, Scapy
- **Testing and CI:** pytest, GitHub Actions

## Getting started

**Prerequisites:** Python 3.12, Node.js 20.19 or newer

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python server.py               # http://127.0.0.1:5000
```

### Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev                    # http://localhost:5173
```

The API address defaults to `http://127.0.0.1:5000`. To change it, create `frontend/.env`:

```env
VITE_API_BASE=https://your-backend-url
```

## API reference

| Method | Endpoint | Body |
|---|---|---|
| GET | `/api/health` | none |
| POST | `/api/subnet` | `{"ip": "192.168.10.130", "mask": "/26"}` |
| GET | `/api/classful/<ip>` | none |
| POST | `/api/vlsm` | `{"base_ip": "192.168.1.0", "base_prefix": 24, "hosts": [100, 50, 20]}` |
| POST | `/api/tree/split` | `{"ip": "192.168.1.0", "prefix": 24}` |
| POST | `/api/tree/allocate` | `{"base_ip": "192.168.1.0", "base_prefix": 24, "hosts": [100, 50], "labels": ["Sales", "HR"]}` |
| POST | `/api/supernet` | `{"networks": ["192.168.0.0/24", "192.168.1.0/24"]}` |
| POST | `/api/ipv6/subnet` | `{"network": "2001:db8::/48", "new_prefix": 64}` |
| POST | `/api/ipconvert` | `{"address": "192.168.1.1"}` |
| POST | `/api/header` | `{"hex": "<IPv4 header bytes in hex>"}` |
| GET | `/api/header/sample` | none |

Example:

```bash
curl -X POST http://127.0.0.1:5000/api/subnet \
  -H "Content-Type: application/json" \
  -d '{"ip": "192.168.10.130", "mask": "/26"}'
```

This returns network `192.168.10.128`, broadcast `192.168.10.191` and 62 usable hosts.

## Testing

```bash
cd backend
python -m pytest -v
```

CI runs the backend tests and a frontend production build on pushes to `main` and on pull requests.

## Project structure

```
├── backend/
│   ├── server.py            # Flask routes
│   ├── subnet_engine.py     # bitwise subnetting, classful info, VLSM
│   ├── subnet_tree.py       # split and allocation tree
│   ├── supernet.py          # route summarization
│   ├── ipv6_subnet.py       # IPv6 subnetting
│   ├── ipv6_converter.py    # IPv4/IPv6 conversion
│   ├── header_analyzer.py   # IPv4 header decoding
│   └── test_*.py
├── frontend/
│   └── src/                 # App.jsx and one panel per feature
└── .github/workflows/ci.yml
```
