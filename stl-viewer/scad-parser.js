/**
 * Simple parser for OpenSCAD top-level parameters.
 * Looks for lines like:
 * name = value; // description [min:max:step]
 */
export function parseParameters(code) {
    const params = [];
    const lines = code.split('\n');
    
    // Regex to match top-level assignments: name = value; // metadata
    // This is a simplified parser.
    const paramRegex = /^([a-zA-Z0-9_$]+)\s*=\s*([^;]+);(?:\s*\/\/\s*(.*))?$/;
    
    for (let line of lines) {
        line = line.trim();
        const match = line.match(paramRegex);
        if (match) {
            const name = match[1];
            let valueRaw = match[2].trim();
            const metadata = match[3] || "";
            
            let value = valueRaw;
            let type = 'string';
            
            if (valueRaw === 'true' || valueRaw === 'false') {
                value = valueRaw === 'true';
                type = 'boolean';
            } else if (!isNaN(parseFloat(valueRaw))) {
                value = parseFloat(valueRaw);
                type = 'number';
            }
            
            const param = { name, value, type, original: valueRaw, metadata };
            
            // Try to parse range/metadata: [min:max:step] or list [val1, val2]
            const rangeMatch = metadata.match(/\[([^\]]+)\]/);
            if (rangeMatch) {
                const parts = rangeMatch[1].split(':');
                if (parts.length >= 2) {
                    param.min = parseFloat(parts[0]);
                    param.max = parseFloat(parts[1]);
                    if (parts.length === 3) param.step = parseFloat(parts[2]);
                } else if (rangeMatch[1].includes(',')) {
                    param.options = rangeMatch[1].split(',').map(s => s.trim());
                    param.type = 'select';
                }
            }
            
            params.push(param);
        }
    }
    return params;
}

export function updateCodeWithParameters(code, paramValues) {
    let newCode = code;
    for (const [name, value] of Object.entries(paramValues)) {
        const regex = new RegExp(`^(\\s*${name}\\s*=\\s*)[^;]+(;.*)$`, 'm');
        newCode = newCode.replace(regex, `$1${value}$2`);
    }
    return newCode;
}
