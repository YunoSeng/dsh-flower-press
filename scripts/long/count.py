"""Small offline subprocess for counting strings with the pinned model tokenizer."""
import json
import sys
from tokenizers import Tokenizer

tok = Tokenizer.from_file(sys.argv[1])
for line in sys.stdin.buffer:
    strings = json.loads(line)
    print(json.dumps([len(seq.ids) for seq in tok.encode_batch(strings, add_special_tokens=False)]), flush=True)
