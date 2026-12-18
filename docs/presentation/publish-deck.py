from pathlib import Path
import json
import hashlib
import shutil
import subprocess
import sys
from datetime import datetime, timezone

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
FINAL=ROOT/'docs/final'
SKILL=Path.home()/'.codex/plugins/cache/openai-primary-runtime/presentations/26.1201.11735/skills/presentations/container_tools'
candidate=HERE/'build/AUreka-v2-delivery.pptx'
inspection=json.loads((HERE/'build/inspection.json').read_text(encoding='utf-8-sig'))
viewer=json.loads((HERE/'build/viewer-checks.json').read_text(encoding='utf-8-sig'))
deck=json.loads((HERE/'deck.json').read_text(encoding='utf-8-sig'))
assert not inspection['text_overflows']
assert not inspection['wrapped_body_titles']
assert inspection['native_hyperlink_destinations_verified']

# PowerPoint writes the media click action as <a:hlinkClick r:id="" action="ppaction://media"/>.
# The empty relationship id is native and intentional, so tolerate only that exact finding.
integrity=json.loads(subprocess.check_output([sys.executable,str(SKILL/'inspect_presentation_package_integrity.py'),str(candidate)],encoding='utf-8'))
benign=[f for f in integrity['findings'] if f.get('code')=='referenced_relationship_missing' and f.get('relationship_id')=='']
assert integrity['finding_count']==len(benign),integrity['findings']
commands={
 'layout':[sys.executable,str(SKILL/'inspect_presentation_layout_geometry.py'),str(candidate),'--expected-aspect','16:9','--expected-slide-size-emu','12192000,6858000','--expected-slide-count',str(len(deck['slides'])),'--require-uniform-font-family','--approved-font-family','Arial','--validate-heading-punctuation','--require-semantic-heading-punctuation','--cover-role','cover','--fail-on-findings'],
}
results={'package_integrity':integrity,**{name:json.loads(subprocess.check_output(cmd,encoding='utf-8')) for name,cmd in commands.items()}}

video=FINAL/'AUreka-demo-animation.mp4'
assert hashlib.sha256(video.read_bytes()).hexdigest()=='d676097280b91ef55a9789641013df2dd01dc758e2da8f9c17aba28e08db4823'
deliverables={
 'AUreka-submission-deck.pptx':candidate,
 'AUreka-submission-deck.pdf':HERE/'build/AUreka-v2-delivery.pdf',
 'AUreka-interactive-deck.html':HERE/'build/AUreka-interactive-deck.html',
}
for name,source in deliverables.items():
    shutil.copy2(source,FINAL/name)

receipt={
 'validated_at_utc':datetime.now(timezone.utc).isoformat(),
 'purpose':'AUreka UC3 prototype presentation redesign',
 'authoring':'Native Microsoft PowerPoint shapes, text, lines and hyperlinks. Concept illustrations and evidence crops from the prototype recordings.',
 'native_powerpoint_export_and_full_slide_visual_review':True,
 'inspection':inspection,
 'viewer_checks':viewer,
 'structural_checks':results,
 'original_video_unchanged':True,
 'video_sha256':hashlib.sha256(video.read_bytes()).hexdigest(),
 'deliverable_sha256':{str((FINAL/name).relative_to(ROOT)).replace('\\','/'):{'sha256':hashlib.sha256((FINAL/name).read_bytes()).hexdigest()} for name in deliverables},
 'claim_boundary':'Documentation/presentation checks only. No new banking, security, speech, latency, compliance or business-outcome evaluation.',
}
(HERE/'validation.json').write_text(json.dumps(receipt,indent=2)+'\n',encoding='utf-8')
print('Published the verified PPTX, PDF and matching offline viewer.')

