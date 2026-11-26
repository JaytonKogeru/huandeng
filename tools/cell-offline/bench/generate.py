"""Recreate benchmark from public Fisher data."""
from pathlib import Path
import json
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch
from PIL import Image, ImageFilter
from sklearn.datasets import load_iris
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.pipeline import make_pipeline
from sklearn.metrics import confusion_matrix

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'inputs'
COLOR = ['#137C7A', '#F0A45B', '#355D9A']
INK = '#172E43'
manifest = {}
plt.rcParams.update({'font.family':'DejaVu Sans', 'font.size':19, 'text.color':INK,
                     'axes.labelcolor':INK, 'xtick.color':INK, 'ytick.color':INK})

def record(name, fig, labels, source, features, lead='ready'):
    OUT.mkdir(parents=True,exist_ok=True)
    out = OUT / (name+'.png')
    fig.savefig(out, dpi=160, facecolor='white')
    plt.close(fig)
    manifest[out.name] = dict(critical_labels=labels, source=source, features=features, expected=lead)

iris = load_iris()
dataset = 'https://scikit-learn.org/stable/modules/generated/sklearn.datasets.load_iris.html'
workflow = 'https://scikit-learn.org/stable/auto_examples/model_selection/plot_confusion_matrix.html'
A,B,C,D = train_test_split(iris.data, iris.target, test_size=.30, random_state=0, stratify=iris.target)
model = make_pipeline(StandardScaler(), SVC(kernel='linear', C=.01)).fit(A,C)
cm = confusion_matrix(D, model.predict(B))
fig, ax = plt.subplots(figsize=(9,5.625), layout='constrained')
ax.imshow(cm, cmap=matplotlib.colors.ListedColormap(['#F1F5F9','#CAE6E8','#72BCBB','#257B81']), vmin=0,vmax=15)
for r in range(3):
    for c in range(3):
        ax.text(c,r,str(cm[r,c]),ha='center',va='center',color=('white' if cm[r,c]>=12 else INK),fontsize=23)
names=['Setosa','Versicolor','Virginica']
ax.set_xticks(range(3), names)
ax.set_yticks(range(3), names)
ax.set(xlabel='Predicted class',ylabel='True class')
ax.set_title('Iris classifier results',fontsize=25,pad=16,loc='left')
for sp in ax.spines.values(): sp.set_visible(False)
record('iris-confusion',fig,['Iris classifier results','Predicted class','True class'] + names*2 +
       [str(x) for x in cm.ravel()], [dataset,workflow],
       ['colored touching cells', 'dark text on pale background', 'white text on dark background', 'rotated axis label'], 'review')

fig,ax=plt.subplots(figsize=(9,5.625))
ax.set(xlim=(0,900),ylim=(0,562.5)); ax.axis('off')
ax.text(45,490,'Reproducible classification workflow',size=23,weight='bold')
ax.text(45,448,'150 iris specimens, stratified 70/30 split',size=18)
boxes=[(45,269,'Iris data',COLOR[0]),(326,269,'Split data',COLOR[2]),(608,311,'Train model',COLOR[0]),(608,139,'Test model',COLOR[0])]
for x,y,label,color in boxes:
    ax.add_patch(FancyBboxPatch((x,y),236,86,boxstyle='round,pad=0,rounding_size=19',
                               facecolor='#F1F8F8',edgecolor=color,linewidth=2.4))
    ax.text(x+118,y+43,label,fontsize=19,va='center',ha='center')
for x,y,X,Y in [(281,312,325,312),(563,315,606,353),(563,289,606,177),(726,310,726,226)]:
    ax.add_patch(FancyArrowPatch((x,y),(X,Y),arrowstyle='-|>',mutation_scale=18,lw=2.4,color=INK))
ax.text(728,77,'45 held-out samples',ha='center',size=16)
fig.subplots_adjust(left=0,right=1,top=1,bottom=0)
record('iris-workflow',fig,['Reproducible classification workflow','150 iris specimens, stratified 70/30 split','Iris data','Split data','Train model','Test model','45 held-out samples'],
       [dataset,workflow],['four arrowheads with directed links','multiple independent outlined rounded boxes','dark editable labels over background fill'])

fig,ax=plt.subplots(figsize=(9,5.625), layout='constrained')
for i,name in enumerate(names):
    p=iris.data[iris.target==i]
    ax.scatter(p[:,2],p[:,3],s=55,label=name,c=COLOR[i],edgecolors='white',linewidth=.6)
ax.set_title('Petal measurements by species',weight='bold',loc='left',pad=16)
ax.set(xlabel='Petal length (cm)',ylabel='Petal width (cm)')
ax.set_xticks([1,2,3,4,5,6,7]); ax.set_yticks([0,0.5,1,1.5,2,2.5])
ax.spines[['top','right']].set_visible(False)
ax.legend(loc='upper left',frameon=False)
record('iris-scatter',fig,['Petal measurements by species','Petal length (cm)','Petal width (cm)']+names,
       [dataset],['data-dense geometry','thin axes and closely spaced markers','rotated axis label'], 'review')
p=OUT/'iris-workflow.png'
small=OUT/'iris-workflow-degraded.jpg'
image=Image.open(p).convert('RGB')
image.thumbnail((485,310), Image.Resampling.LANCZOS)
image.filter(ImageFilter.GaussianBlur(.75)).save(small,quality=48)
manifest[small.name]={**manifest[p.name],'expected':'review','degrade':'485px wide; Lanczos, Gaussian blur 0.75px, JPEG quality 48'}
(ROOT/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False)+'\n')
