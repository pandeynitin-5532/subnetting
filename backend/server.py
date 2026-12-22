"""
Flask API for the Subnetting Visualizer.

Run with:
    python app.py

Endpoints:
    POST /api/subnet            { "ip": "...", "mask": "..." }  -> full subnet breakdown
    GET  /api/classful/<ip>     -> classful (A/B/C) info
    POST /api/vlsm              { "base_ip": "...", "base_prefix": 24, "hosts": [50,20,10] }
    GET  /api/health            -> simple health check
"""

from flask import Flask, request, jsonify
from flask_cors import CORS
from header_analyzer import analyze_header, sample_header
from subnet_tree import split_block, allocation_tree_from_vlsm
from ipv6_converter import convert as convert_ip 
from supernet import summarize
from ipv6_subnet import split_v6
from subnet_engine import (
    calculate_subnet,
    classful_info,
    vlsm_split,
    InvalidInputError,
)

app = Flask(__name__)
CORS(app)  # allow the frontend (different port/origin) to call this API


@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "ok"})


@app.route("/api/subnet", methods=["POST"])
def subnet():
    data = request.get_json(silent=True) or {}
    ip = data.get("ip")
    mask = data.get("mask")

    if not ip or not mask:
        return jsonify({"error": "Both 'ip' and 'mask' fields are required"}), 400

    try:
        result = calculate_subnet(ip, mask)
        response = result.to_dict()
        response["classful"] = classful_info(ip)
        return jsonify(response)
    except InvalidInputError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        return jsonify({"error": f"Unexpected error: {e}"}), 500


@app.route("/api/classful/<ip>", methods=["GET"])
def classful(ip):
    try:
        return jsonify(classful_info(ip))
    except InvalidInputError as e:
        return jsonify({"error": str(e)}), 400


@app.route("/api/vlsm", methods=["POST"])
def vlsm():
    data = request.get_json(silent=True) or {}
    base_ip = data.get("base_ip")
    base_prefix = data.get("base_prefix")
    hosts = data.get("hosts")

    if not base_ip or base_prefix is None or not hosts:
        return jsonify({
            "error": "'base_ip', 'base_prefix', and 'hosts' (list) are required"
        }), 400

    try:
        result = vlsm_split(base_ip, int(base_prefix), hosts)
        return jsonify({"allocations": result})
    except InvalidInputError as e:
        return jsonify({"error": str(e)}), 400
    except Exception as e:
        return jsonify({"error": f"Unexpected error: {e}"}), 500

@app.route('/api/header', methods=['POST'])
def api_header():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(analyze_header(data.get('hex', '')))
    except ValueError as e:
        return jsonify({'error': str(e)}), 400


@app.route('/api/header/sample')
def api_header_sample():
    return jsonify({'hex': sample_header()})

@app.route("/api/tree/split", methods=["POST"])
def api_tree_split():
    data = request.get_json(silent=True) or {}
    try:
        children = split_block(data.get("ip"), int(data.get("prefix")))
        return jsonify({"children": children})
    except InvalidInputError as e:
        return jsonify({"error": str(e)}), 400
    except (TypeError, ValueError) as e:
        return jsonify({"error": str(e)}), 400


@app.route("/api/tree/allocate", methods=["POST"])
def api_tree_allocate():
    data = request.get_json(silent=True) or {}
    try:
        result = allocation_tree_from_vlsm(
            data.get("base_ip"),
            int(data.get("base_prefix")),
            data.get("hosts"),
            data.get("labels"),
        )
        return jsonify(result)  # must contain "tree" and "summary"
    except InvalidInputError as e:
        return jsonify({"error": str(e)}), 400
    except (TypeError, ValueError) as e:
        return jsonify({"error": str(e)}), 400
@app.route("/api/ipconvert", methods=["POST"])
def api_ipconvert():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(convert_ip(data.get("address")))
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
@app.route("/api/supernet", methods=["POST"])
def api_supernet():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(summarize(data.get("networks") or []))
    except ValueError as e:
        return jsonify({"error": str(e)}), 400


@app.route("/api/ipv6/subnet", methods=["POST"])
def api_ipv6_subnet():
    data = request.get_json(silent=True) or {}
    try:
        return jsonify(split_v6(data.get("network"), data.get("new_prefix")))
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    
if __name__ == "__main__":
    app.run(debug=True, port=5000)

