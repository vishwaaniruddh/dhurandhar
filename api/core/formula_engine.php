<?php
// formula_engine.php - Safe mathematical formula evaluation for salary structures

class SalaryFormulaEngine {
    private $variables = [];

    public function __construct(array $variables = []) {
        $this->variables = array_change_key_case($variables, CASE_UPPER);
    }

    public function setVariable($name, $value) {
        $this->variables[strtoupper($name)] = floatval($value);
    }

    public function evaluate($expression) {
        if ($expression === null || trim($expression) === '') {
            return 0.0;
        }

        // Replace [VARIABLE_NAME] with numeric value
        $expr = preg_replace_callback('/\[([A-Za-z0-9_]+)\]/', function($matches) {
            $varName = strtoupper($matches[1]);
            return isset($this->variables[$varName]) ? (string)$this->variables[$varName] : '0';
        }, $expression);

        // Remove whitespace
        $expr = str_replace(' ', '', $expr);

        // Check for disallowed characters
        if (preg_match('/[^0-9\.\+\-\*\/\(\)\,minaxround]/i', $expr)) {
            return 0.0;
        }

        try {
            $parser = new MathParser($expr);
            $result = $parser->parse();
            return is_nan($result) || is_infinite($result) ? 0.0 : round($result, 2);
        } catch (Exception $e) {
            return 0.0;
        }
    }
}

class MathParser {
    private $src;
    private $pos = 0;
    private $len;

    public function __construct($src) {
        $this->src = $src;
        $this->len = strlen($src);
    }

    public function parse() {
        $res = $this->parseAddSub();
        return $res;
    }

    private function parseAddSub() {
        $val = $this->parseMulDiv();
        while ($this->pos < $this->len) {
            $char = $this->src[$this->pos];
            if ($char === '+') {
                $this->pos++;
                $val += $this->parseMulDiv();
            } elseif ($char === '-') {
                $this->pos++;
                $val -= $this->parseMulDiv();
            } else {
                break;
            }
        }
        return $val;
    }

    private function parseMulDiv() {
        $val = $this->parseFactor();
        while ($this->pos < $this->len) {
            $char = $this->src[$this->pos];
            if ($char === '*') {
                $this->pos++;
                $val *= $this->parseFactor();
            } elseif ($char === '/') {
                $this->pos++;
                $denom = $this->parseFactor();
                $val = ($denom != 0) ? ($val / $denom) : 0;
            } else {
                break;
            }
        }
        return $val;
    }

    private function parseFactor() {
        if ($this->pos >= $this->len) return 0;

        // Unary minus/plus
        if ($this->src[$this->pos] === '-') {
            $this->pos++;
            return -$this->parseFactor();
        }
        if ($this->src[$this->pos] === '+') {
            $this->pos++;
            return $this->parseFactor();
        }

        // Parentheses
        if ($this->src[$this->pos] === '(') {
            $this->pos++;
            $val = $this->parseAddSub();
            if ($this->pos < $this->len && $this->src[$this->pos] === ')') {
                $this->pos++;
            }
            return $val;
        }

        // Functions: min(a,b), max(a,b), round(a,b)
        if (substr($this->src, $this->pos, 4) === 'min(') {
            $this->pos += 4;
            $args = $this->parseArgs();
            return empty($args) ? 0 : min($args);
        }
        if (substr($this->src, $this->pos, 4) === 'max(') {
            $this->pos += 4;
            $args = $this->parseArgs();
            return empty($args) ? 0 : max($args);
        }
        if (substr($this->src, $this->pos, 6) === 'round(') {
            $this->pos += 6;
            $args = $this->parseArgs();
            return empty($args) ? 0 : round($args[0], isset($args[1]) ? (int)$args[1] : 2);
        }

        // Number (integer or decimal)
        $start = $this->pos;
        while ($this->pos < $this->len && (ctype_digit($this->src[$this->pos]) || $this->src[$this->pos] === '.')) {
            $this->pos++;
        }
        if ($this->pos > $start) {
            return floatval(substr($this->src, $start, $this->pos - $start));
        }

        $this->pos++;
        return 0;
    }

    private function parseArgs() {
        $args = [];
        if ($this->pos < $this->len && $this->src[$this->pos] !== ')') {
            $args[] = $this->parseAddSub();
            while ($this->pos < $this->len && $this->src[$this->pos] === ',') {
                $this->pos++;
                $args[] = $this->parseAddSub();
            }
        }
        if ($this->pos < $this->len && $this->src[$this->pos] === ')') {
            $this->pos++;
        }
        return $args;
    }
}
