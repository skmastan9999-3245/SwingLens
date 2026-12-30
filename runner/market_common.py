import re
from datetime import timezone,timedelta
IST=timezone(timedelta(hours=5,minutes=30))
SYMBOL=re.compile(r'[A-Z0-9][A-Z0-9&_.-]{0,34}')
