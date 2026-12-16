import base64, json, time, urllib.request, urllib.error

host='http://127.0.0.1:8080/v1/projects/demo-aquacart/databases/(default)/documents/'
def segment(value):
    return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip('=')
def token(uid):
    now=int(time.time())
    return '.'.join([segment({'alg':'none','typ':'JWT'}),segment({
        'sub':uid,'user_id':uid,'iat':now,'exp':now+3600,'auth_time':now,
        'aud':'demo-aquacart','iss':'https://securetoken.google.com/demo-aquacart',
        'firebase':{'sign_in_provider':'password'}
    }), ''])
def req(path,key=None,method='GET',body=None):
    request=urllib.request.Request(host+path,method=method,
        headers=({'Authorization':'Bearer '+key} if key else {}) | {'Content-Type':'application/json'},
        data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(request,timeout=5) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
def fields(**kwargs):
    return {'fields':{key:{'stringValue':value} for key,value in kwargs.items()}}

assert req('users/admin','owner','PATCH',fields(role='admin'))==200
assert req('users/alice','owner','PATCH',fields(role='customer'))==200
assert req('orders/paid-order','owner','PATCH',fields(uid='alice',status='paid'))==200
assert req('services/visit','owner','PATCH',fields(uid='alice',status='requested'))==200
assert req('attempts/private','owner','PATCH',fields(uid='alice'))==200
assert req('orders/paid-order',token('alice'))==200
assert req('orders/paid-order',token('bob'))==403
assert req('orders/paid-order',token('admin'))==200
assert req('services/visit',token('alice'))==200
assert req('services/visit',token('bob'))==403
assert req('orders/paid-order')==403
assert req('orders/paid-order',token('admin'),'PATCH',fields(status='shipped'))==403
assert req('users/alice',token('alice'),'PATCH',fields(role='admin'))==403
assert req('attempts/private',token('alice'))==403
assert req('users',token('alice'))==403
assert req('users',token('admin'))==200
print('Firestore rules passed: owner and admin access, customer isolation, protected roles and server-only writes.')
