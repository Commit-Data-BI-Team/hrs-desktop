import contextlib
import io
import json
import os
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..','..','scripts')))
import meetings_fetch
from meetings_fetch import fetch_events, normalize_calendar_events

ROOT='https://graph.microsoft.com/v1.0/me/calendarView'
class Reply:
    def __init__(self, status, payload=None, headers=None):
        self.status_code,self.payload,self.headers=status,payload or {},headers or {}
    def json(self):
        return self.payload

class CalendarImportTest(unittest.TestCase):
    def test_long_unicode_meeting_fits_ipc_without_losing_rest_of_month(self):
        event={'subject':'א🙂'*400,'start':{'dateTime':'2026-11-18T07:00:00.0000000Z'},
               'end':{'dateTime':'2026-11-18T08:00:00Z'},'attendees':[{'emailAddress':{'name':'א'*510,'address':'x'*330}}]*50}
        items=normalize_calendar_events([event,None,{**event,'subject':'second'}],'Asia/Jerusalem')
        self.assertEqual(len(items),2)
        self.assertEqual(items[0]['startTime'],'2026-11-18 09:00:00')
        self.assertLessEqual(len(items[0]['subject'].encode('utf-16-le'))//2,500)
        self.assertLessEqual(len(items[0]['participants'].encode('utf-16-le'))//2,20000)
        self.assertEqual(items[0]['attendeeEmails'],[])
        self.assertEqual(items[1]['subject'],'second')

    def test_temporarily_throttled_page_retries_once_without_returning_partial_month(self):
        calls=[]
        replies=iter([Reply(200,{'value':[1],'@odata.nextLink':ROOT+'?p=2'}),Reply(429,headers={'Retry-After':'1'}),Reply(200,{'value':[2]})])
        def get(url, **args):
            self.assertFalse(args['allow_redirects']); calls.append(url); return next(replies)
        waits=[]
        self.assertEqual(fetch_events(ROOT,{},get=get,sleep=waits.append),[1,2])
        self.assertEqual(calls,[ROOT,ROOT+'?p=2',ROOT+'?p=2'])
        self.assertEqual(waits,[1])

    def test_a_busy_microsoft_is_asked_again_for_up_to_a_minute_in_all(self):
        # Microsoft allows four requests at a time for one mailbox, and a mail reading beside the calendar can use all of them.
        busy=lambda *seconds:[Reply(429,headers={} if one is None else {'Retry-After':one}) for one in seconds]
        first,last=Reply(200,{'value':[1],'@odata.nextLink':ROOT+'?p=2'}),Reply(200,{'value':[2]})
        failed='Graph calendar request failed (429); no partial month was imported.'
        for name,replies,got,waited in [
            ('as long as Microsoft says',[*busy('45'),last],[2],45),
            ('longer and longer when it does not say',[*busy(*[None]*9),last],[2],1+2+4+6*8),
            ('what is no number of seconds says nothing',[*busy('','soon','1.5','-3','²'),last],[2],1+2+4+8+8),
            ('never at once',[*busy('0','0'),last],[2],2),
            ('the other status for it',[Reply(503,headers={'Retry-After':'20'}),last],[2],20),
            ('all pages together',[*busy('30'),first,*busy('30'),last],[1,2],60),
            # It gives up before a wait that is too long, not after it.
            ('too long',busy('61'),failed,0),
            ('too long together',[*busy('30'),first,*busy('31')],failed,30),
            ('without an end',busy(*[None]*10),failed,55),
            ('at once without an end',busy(*['0']*61),failed,60),
        ]:
            with self.subTest(name),contextlib.redirect_stderr(io.StringIO()):
                left,waits=list(replies),[]
                try:
                    ends=fetch_events(ROOT,{},get=lambda *_,**__:left.pop(0),sleep=waits.append)
                except RuntimeError as error:
                    ends=str(error)
                self.assertEqual((ends,sum(waits),left),(got,waited,[]))
                # Windows can end the program only between two waits.
                self.assertLessEqual(max(waits,default=0),1)

    def test_no_retry_on_auth_rejection_or_invalid_or_repeated_continuation(self):
        for reply in [Reply(403),Reply(200,{}),Reply(200,{'value':[],'@odata.nextLink':ROOT}),Reply(200,{'value':[],'@odata.nextLink':'https://example.invalid/elsewhere'})]:
            calls=[]
            def get(url,**_):
                calls.append(url);return reply
            with self.assertRaises(RuntimeError):
                fetch_events(ROOT,{},get=get,sleep=lambda _: self.fail('unexpected retry'))
            self.assertEqual(calls,[ROOT])

    def test_cancelled_and_declined_meetings_are_left_out(self):
        def event(subject,**more):
            return {'subject':subject,'start':{'dateTime':'2026-12-22T08:00:00Z'},'end':{'dateTime':'2026-12-22T09:00:00Z'},**more}
        answer=lambda response:{'responseStatus':{'response':response,'time':'2026-12-20T08:00:00Z'}}
        off=[event('בוטל: סטטוס שבועי',isCancelled=True,**answer('accepted')),event('Planning',isCancelled=False,**answer('declined'))]
        on=[event('Own',isCancelled=False,**answer('organizer')),event('Review',isCancelled=False,**answer('accepted')),event('Maybe',**answer('tentativelyAccepted')),
            event('Open',**answer('notResponded')),event('Old list',responseStatus=None)]
        with contextlib.redirect_stderr(io.StringIO()):
            left=normalize_calendar_events(off+on,'Asia/Jerusalem')
            self.assertEqual([item['subject'] for item in left],['Own','Review','Maybe','Open','Old list'])
            # A month in which nothing took place is an empty month and not a failed import. Unreadable dates still are one.
            self.assertEqual(normalize_calendar_events(off,'Asia/Jerusalem'),[])
            with self.assertRaisesRegex(ValueError,'usable dates'):
                normalize_calendar_events(off+[{'subject':'Broken'}],'Asia/Jerusalem')

    def test_a_comma_inside_a_name_does_not_make_two_people(self):
        def people(*names):
            event={'subject':'Planning','start':{'dateTime':'2026-12-22T08:00:00Z'},'end':{'dateTime':'2026-12-22T09:00:00Z'},
                   'attendees':[{'emailAddress':{'name':name,'address':f'guest{index}@example.invalid'}} for index,name in enumerate(names)]}
            return normalize_calendar_events([event],'Asia/Jerusalem')[0]['participants']
        self.assertEqual(people('Example, Dana','נועה הדגמה','Room; second floor'),'Example, Dana; נועה הדגמה; Room, second floor')
        self.assertEqual(people('Example, Dana'),'Example, Dana')

    def test_microsoft_is_asked_whether_a_meeting_was_cancelled_or_declined(self):
        asked=[]
        def fetch(url,headers):
            asked.append(url)
            return [{'subject':'Planning','isCancelled':True}]
        printed=io.StringIO()
        with patch.object(meetings_fetch,'obtain_graph_token_via_browser',return_value='token'),patch.object(meetings_fetch,'fetch_events',fetch), \
             patch.object(sys,'argv',['meetings_fetch','--month','2026-12']),contextlib.redirect_stdout(printed),contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(meetings_fetch.main(),0)
        fields=asked[0].split('$select=')[1].split('&')[0].split(',')
        self.assertIn('isCancelled',fields)
        self.assertIn('responseStatus',fields)
        self.assertEqual(json.loads(printed.getvalue()),{'month':'2026-12','count':0,'meetings':[]})
