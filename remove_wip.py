import os
import shutil
import re

wip_parts = ['schatzilein', 'habit-tracker', 'activity-tracker', 'title-extractor', 'emoji', 'oripa-web', 'road-bingo']

def remove_wip_from_index():
    with open('index.html', 'r') as f:
        content = f.read()
    
    for tool in wip_parts:
        pattern = r'\s*<tc-tool-item[^>]+action="[^"]*' + tool + r'[^"]*".*?</tc-tool-item>'
        content = re.sub(pattern, '', content, flags=re.DOTALL)
        
    with open('index.html', 'w') as f:
        f.write(content)

def remove_wip_dirs():
    for d in wip_parts:
        if os.path.exists(d):
            shutil.rmtree(d)

if __name__ == "__main__":
    remove_wip_from_index()
    remove_wip_dirs()
